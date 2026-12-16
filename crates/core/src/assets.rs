//! The library. Files are named by their content, so the same file is stored once and can never be overwritten.
use crate::{Core, engines::install, types::Asset, util};
use anyhow::{Context, Result, anyhow, bail};
use image::{DynamicImage, ImageReader};
use rusqlite::params;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::{Cursor, Read},
    path::{Path, PathBuf},
};

/// How long deleted things stay in the bin.
const BIN: i64 = 30 * 24 * 3600 * 1000;

/// A finished file, before it is in the library.
pub struct Made {
    pub path: PathBuf,
    pub kind: String,
    pub meta: Value,
    pub text: Option<String>,
}

const TYPES: &[(&str, &str, &str)] = &[
    ("png", "image", "image/png"),
    ("jpg", "image", "image/jpeg"),
    ("jpeg", "image", "image/jpeg"),
    ("webp", "image", "image/webp"),
    ("mp4", "video", "video/mp4"),
    ("webm", "video", "video/webm"),
    ("mov", "video", "video/quicktime"),
    ("mkv", "video", "video/x-matroska"),
    ("mp3", "audio", "audio/mpeg"),
    ("wav", "audio", "audio/wav"),
    ("flac", "audio", "audio/flac"),
    ("ogg", "audio", "audio/ogg"),
    ("opus", "audio", "audio/ogg"),
    ("m4a", "audio", "audio/mp4"),
    ("glb", "3d", "model/gltf-binary"),
];
/// Kind and content type from a file name, for files null can work with.
pub fn type_of(name: &str) -> Option<(&'static str, &'static str, &'static str)> {
    let ext = Path::new(name).extension()?.to_str()?.to_lowercase();
    TYPES.iter().find(|t| t.0 == ext).copied()
}

fn open_image(path: &Path) -> Result<DynamicImage> {
    let mut r = ImageReader::open(path)?.with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(16384);
    limits.max_image_height = Some(16384);
    r.limits(limits);
    Ok(r.decode()?)
}
/// A JPEG no larger than this on its longest side.
pub fn shrink(path: &Path, side: u32) -> Result<Vec<u8>> {
    let mut out = Cursor::new(vec![]);
    open_image(path)?.thumbnail(side, side).to_rgb8().write_to(&mut out, image::ImageFormat::Jpeg)?;
    Ok(out.into_inner())
}

struct Look {
    thumb: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    seconds: Option<f64>,
    peaks: Option<Vec<f32>>,
}

impl Core {
    pub fn asset_path(&self, a: &Asset) -> PathBuf {
        self.paths.assets().join(&a.file)
    }
    pub fn asset(&self, id: &str) -> Result<Option<Asset>> {
        Ok(self.db.query::<Asset>("SELECT data FROM assets WHERE id = ?1", [id])?.pop())
    }
    /// Everything that is not in the bin, newest first.
    pub fn library(&self) -> Result<Vec<Asset>> {
        self.db.query("SELECT data FROM assets WHERE deleted IS NULL ORDER BY at DESC", [])
    }
    pub fn bin(&self) -> Result<Vec<Asset>> {
        self.db.query("SELECT data FROM assets WHERE deleted IS NOT NULL ORDER BY deleted DESC", [])
    }
    pub fn save_asset(&self, a: &Asset) -> Result<()> {
        let data = serde_json::to_string(a)?;
        let sql =
            "INSERT INTO assets(id, at, project, hash, deleted, data) VALUES(?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO UPDATE SET project = ?3, deleted = ?5, data = ?6";
        self.db.with(|c| c.execute(sql, params![a.id, a.created_at, a.project, a.file, a.deleted_at, data]))?;
        self.emit("asset", json!(a));
        Ok(())
    }

    /// Takes a file into the library. `info` carries everything but what the file itself tells.
    pub async fn keep(&self, made: Made, info: Asset) -> Result<Asset> {
        let name = made.path.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_string();
        let (ext, kind, mime) = type_of(&name).ok_or_else(|| anyhow!("{name} is not a file type that null works with."))?;
        let path = made.path.clone();
        let (hash, bytes) = tokio::task::spawn_blocking(move || hash_of(&path)).await??;
        let file = format!("{hash}.{ext}");
        let to = self.paths.assets().join(&file);
        if !to.exists() && std::fs::rename(&made.path, &to).is_err() {
            // another drive: copy under a temporary name first, so a half-written file never gets the real one
            let part = to.with_extension("part");
            std::fs::copy(&made.path, &part).with_context(|| format!("could not store {name}"))?;
            std::fs::rename(&part, &to)?;
        }
        let _ = std::fs::remove_file(&made.path);
        let look = self.look(&to, kind, &hash, &made.meta).await.unwrap_or_else(|e| {
            tracing::warn!("no picture for {name}: {e:#}");
            Look { thumb: None, width: None, height: None, seconds: None, peaks: None }
        });
        let a = Asset {
            id: util::id("a"),
            kind: kind.into(),
            file,
            mime: mime.into(),
            bytes,
            thumb: look.thumb.or(info.thumb),
            width: look.width,
            height: look.height,
            seconds: look.seconds,
            peaks: look.peaks,
            text: made.text,
            created_at: util::now(),
            ..info
        };
        self.save_asset(&a)?;
        Ok(a)
    }

    /// Brings in a file that the person or an agent chose. The original is left alone.
    pub async fn import(&self, path: &Path, name: &str, project: &str, agent: Option<String>) -> Result<Asset> {
        let (ext, ..) = type_of(name).ok_or_else(|| anyhow!("null cannot work with {name}. It takes pictures, videos, sound and GLB models."))?;
        let copy = self.paths.work().join(format!("{}.{ext}", util::id("in")));
        tokio::fs::copy(path, &copy).await.with_context(|| format!("Could not read {name}"))?;
        self.import_copy(copy, name, project, agent).await
    }
    /// The same, for a copy that null may move.
    pub async fn import_copy(&self, copy: PathBuf, name: &str, project: &str, agent: Option<String>) -> Result<Asset> {
        if type_of(name).is_some_and(|t| t.1 == "image") {
            let p = copy.clone();
            if tokio::task::spawn_blocking(move || open_image(&p).is_err()).await? {
                let _ = std::fs::remove_file(&copy);
                bail!("{name} could not be opened as a picture.");
            }
        }
        let title = Path::new(name).file_stem().and_then(|s| s.to_str()).unwrap_or(name).to_string();
        let info = Asset {
            name: title,
            project: project.into(),
            agent,
            model: "Your file".into(),
            licence: "open".into(),
            how: Some("Imported".into()),
            tags: vec!["imported".into()],
            ..Default::default()
        };
        let made = Made { path: copy, kind: String::new(), meta: Value::Null, text: None };
        self.keep(made, info).await
    }

    /// Size, length, a small picture and a waveform.
    async fn look(&self, path: &Path, kind: &str, hash: &str, meta: &Value) -> Result<Look> {
        let mut l = Look { thumb: None, width: None, height: None, seconds: meta["duration"].as_f64().or(meta["seconds"].as_f64()), peaks: None };
        let thumbs = self.paths.thumbs();
        if kind == "image" {
            let (p, name, clear) = (path.to_path_buf(), hash.to_string(), thumbs.clone());
            let (w, h, file) = tokio::task::spawn_blocking(move || -> Result<_> {
                let img = open_image(&p)?;
                // pictures with see-through parts stay PNG
                let ext = if img.color().has_alpha() { "png" } else { "jpg" };
                let (file, small) = (format!("{name}.{ext}"), img.thumbnail(640, 640));
                if ext == "png" {
                    small.save(clear.join(&file))?
                } else {
                    small.to_rgb8().save(clear.join(&file))?
                }
                Ok((img.width(), img.height(), file))
            })
            .await??;
            return Ok(Look { thumb: Some(file), width: Some(w), height: Some(h), ..l });
        }
        if kind == "3d" {
            return Ok(l); // the window draws it
        }
        let ffmpeg = install::ffmpeg(&self.paths.engines()).ok_or_else(|| anyhow!("ffmpeg is not installed"))?;
        let probe = util::command(&ffmpeg).args(["-hide_banner", "-i"]).arg(path).output().await?;
        let said = String::from_utf8_lossy(&probe.stderr).into_owned();
        l.seconds = l.seconds.or_else(|| length(&said));
        if kind == "video" {
            if let Some((w, h)) = size(&said) {
                (l.width, l.height) = (Some(w), Some(h));
            }
            let file = format!("{hash}.jpg");
            let out = util::command(&ffmpeg)
                .args(["-v", "error", "-y", "-i"])
                .arg(path)
                .args(["-frames:v", "1", "-vf", "scale='min(640,iw)':-2"])
                .arg(thumbs.join(&file))
                .output()
                .await?;
            l.thumb = out.status.success().then_some(file);
        } else {
            let out = util::command(&ffmpeg).args(["-v", "error", "-i"]).arg(path).args(["-ac", "1", "-ar", "4000", "-f", "s16le", "-"]).output().await?;
            l.peaks = Some(peaks(&out.stdout, 180));
        }
        Ok(l)
    }

    pub fn remove_asset(&self, id: &str) -> Result<()> {
        let mut a = self.asset(id)?.ok_or_else(|| anyhow!("That item is not in the library."))?;
        a.deleted_at = Some(util::now());
        self.save_asset(&a)
    }
    pub fn restore_asset(&self, id: &str) -> Result<()> {
        let mut a = self.asset(id)?.ok_or_else(|| anyhow!("That item is no longer in the bin."))?;
        a.deleted_at = None;
        self.save_asset(&a)
    }
    /// Empties what has been in the bin for 30 days, or all of it when asked.
    pub fn empty_bin(&self, all: bool) -> Result<usize> {
        let limit = if all { i64::MAX } else { util::now() - BIN };
        let old: Vec<Asset> = self.db.query("SELECT data FROM assets WHERE deleted IS NOT NULL AND deleted < ?1", [limit])?;
        for a in &old {
            self.db.with(|c| c.execute("DELETE FROM assets WHERE id = ?1", [&a.id]))?;
            let users: i64 = self.db.with(|c| c.query_row("SELECT count(*) FROM assets WHERE hash = ?1", [&a.file], |r| r.get(0)))?;
            // a 3D model borrows the small picture of what it was made from
            let pictured = self.db.query::<Asset>("SELECT data FROM assets", [])?.iter().any(|x| x.thumb == a.thumb);
            if users == 0 {
                let _ = std::fs::remove_file(self.asset_path(a));
                if let Some(t) = a.thumb.as_ref().filter(|_| !pictured) {
                    let _ = std::fs::remove_file(self.paths.thumbs().join(t));
                }
            }
            self.emit("gone", json!({"id": a.id}));
        }
        Ok(old.len())
    }

    /// Saves a copy in a folder. Never replaces a file that is already there.
    pub fn export(&self, id: &str, folder: &Path) -> Result<PathBuf> {
        let a = self.asset(id)?.ok_or_else(|| anyhow!("That item is not in the library."))?;
        if !folder.is_dir() {
            bail!("The folder {} does not exist.", folder.display());
        }
        let ext = a.file.rsplit('.').next().unwrap_or("bin");
        let clean: String = a.name.chars().map(|c| if c.is_alphanumeric() || " -_,.".contains(c) { c } else { '-' }).take(80).collect();
        let name = Some(clean.trim().trim_matches('.')).filter(|s| !s.is_empty()).unwrap_or("null").to_string();
        let free = (1..10_000).map(|n| folder.join(if n == 1 { format!("{name}.{ext}") } else { format!("{name} ({n}).{ext}") })).find(|p| !p.exists());
        let to = free.ok_or_else(|| anyhow!("There are too many files with that name."))?;
        std::fs::copy(self.asset_path(&a), &to)?;
        Ok(to)
    }
}

/// After an edit, puts back every part of the picture that was not meant to change, pixel for pixel.
/// It finds where the edit really changed something, widens that area a little with a soft edge, and takes only
/// that from the edit. Returns the share of the picture that changed. A change of nearly everything,
/// such as "make it night", is left as the edit made it.
pub fn keep_rest(original: &Path, edited: &Path) -> Result<f32> {
    use image::{GrayImage, Luma, Rgba, RgbaImage, imageops};
    let before = open_image(original)?.to_rgba8();
    let (w, h) = before.dimensions();
    let after = imageops::resize(&open_image(edited)?.to_rgba8(), w, h, imageops::FilterType::Lanczos3);
    // compare small, blurred copies, so noise and tiny shifts do not count as change
    let side = 320.0 / w.max(h) as f32;
    let (sw, sh) = (((w as f32 * side) as u32).max(8), ((h as f32 * side) as u32).max(8));
    let small = |i: &RgbaImage| imageops::blur(&imageops::resize(i, sw, sh, imageops::FilterType::Triangle), 1.2);
    let (a, b) = (small(&before), small(&after));
    let mut changed = GrayImage::from_fn(sw, sh, |x, y| {
        let (p, q) = (a.get_pixel(x, y), b.get_pixel(x, y));
        let d = (0..3).map(|i| (i32::from(p[i]) - i32::from(q[i])).abs()).max().unwrap_or(0);
        Luma([if d > 26 { 255 } else { 0 }])
    });
    let share = changed.pixels().filter(|p| p[0] > 0).count() as f32 / (sw * sh) as f32;
    if share > 0.6 {
        return Ok(1.0);
    }
    // widen the changed area, then soften its edge
    let reach = (sw.max(sh) / 60).max(3) as i32;
    let grown = GrayImage::from_fn(sw, sh, |x, y| {
        let near = (-reach..=reach).any(|dy| {
            (-reach..=reach).any(|dx| {
                let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                nx >= 0 && ny >= 0 && (nx as u32) < sw && (ny as u32) < sh && changed.get_pixel(nx as u32, ny as u32)[0] > 0
            })
        });
        Luma([if near { 255 } else { 0 }])
    });
    changed = imageops::blur(&grown, reach as f32 * 0.8);
    let mask = imageops::resize(&changed, w, h, imageops::FilterType::Triangle);
    let mut after = after;
    match_tone(&before, &mut after, &mask);
    let out = RgbaImage::from_fn(w, h, |x, y| {
        let m = f32::from(mask.get_pixel(x, y)[0]) / 255.0;
        let (p, q) = (before.get_pixel(x, y), after.get_pixel(x, y));
        Rgba(std::array::from_fn(|i| (f32::from(p[i]) * (1.0 - m) + f32::from(q[i]) * m).round() as u8))
    });
    out.save_with_format(edited, image::ImageFormat::Png)?;
    Ok(share)
}

/// Editing models often shift the colour of a whole picture a little. Inside the area that is taken from the edit,
/// that shift is measured on the pixels that hardly changed, and taken away, so no seam shows at the edge of the area.
/// `mask` says how much of the edit is used at each pixel, from 0 to 255.
fn match_tone(before: &image::RgbaImage, after: &mut image::RgbaImage, mask: &image::GrayImage) {
    let mut shift: [Vec<i16>; 3] = [vec![], vec![], vec![]];
    for (x, y, m) in mask.enumerate_pixels() {
        if m[0] < 128 {
            continue;
        }
        let (p, q) = (before.get_pixel(x, y), after.get_pixel(x, y));
        let d: [i16; 3] = std::array::from_fn(|i| i16::from(q[i]) - i16::from(p[i]));
        if d.iter().all(|v| v.abs() < 40) {
            for i in 0..3 {
                shift[i].push(d[i]);
            }
        }
    }
    let inside = mask.pixels().filter(|m| m[0] >= 128).count();
    // only when enough of the area is the same content, so the shift can be told apart from the change
    if inside == 0 || shift[0].len() * 10 < inside {
        return;
    }
    let median: [i16; 3] = std::array::from_fn(|i| {
        let v = &mut shift[i];
        let mid = v.len() / 2;
        *v.select_nth_unstable(mid).1
    });
    if median.iter().all(|m| m.abs() < 2) {
        return;
    }
    for (x, y, q) in after.enumerate_pixels_mut() {
        if mask.get_pixel(x, y)[0] > 0 {
            for i in 0..3 {
                q[i] = (i16::from(q[i]) - median[i]).clamp(0, 255) as u8;
            }
        }
    }
}

/// The part of a picture that a painted edit is made on, (x, y, width, height): what was painted with room around it,
/// so the model sees the setting. Only when that is much smaller than the picture: the edit model draws what it is given
/// at its own full size, so a small area keeps far more detail than if the whole picture were redrawn.
pub fn painted_crop((w, h): (u32, u32), mask: &image::GrayImage) -> Option<(u32, u32, u32, u32)> {
    let (mw, mh) = mask.dimensions();
    let (sx, sy) = (f64::from(w) / f64::from(mw), f64::from(h) / f64::from(mh));
    let (mut x0, mut y0, mut x1, mut y1) = (u32::MAX, u32::MAX, 0, 0);
    for (x, y, m) in mask.enumerate_pixels() {
        if m[0] >= 32 {
            (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x + 1), y1.max(y + 1));
        }
    }
    if x1 == 0 {
        return None;
    }
    let (x0, y0, x1, y1) = (f64::from(x0) * sx, f64::from(y0) * sy, f64::from(x1) * sx, f64::from(y1) * sy);
    let (fw, fh) = (f64::from(w), f64::from(h));
    let room = 0.4 * (x1 - x0).max(y1 - y0) + 0.04 * fw.max(fh);
    let least = (0.25 * fw.max(fh)).max(384.0);
    let side = |a: f64, b: f64, all: f64| -> (u32, u32) {
        let len = ((b - a) + 2.0 * room).max(least).min(all);
        let start = ((a + b) / 2.0 - len / 2.0).clamp(0.0, all - len);
        (start.round() as u32, len.round() as u32)
    };
    let ((x, cw), (y, ch)) = (side(x0, x1, fw), side(y0, y1, fh));
    let (cw, ch) = (cw.min(w - x), ch.min(h - y));
    (f64::from(cw) * f64::from(ch) < 0.55 * fw * fh).then_some((x, y, cw, ch))
}

/// Writes the part of the picture a painted edit is made on, if only a part is used. See [`painted_crop`].
pub fn crop_for_edit(original: &Path, mask: &Path, to: &Path) -> Result<bool> {
    let before = open_image(original)?;
    let Some((x, y, w, h)) = painted_crop((before.width(), before.height()), &open_image(mask)?.to_luma8()) else { return Ok(false) };
    before.crop_imm(x, y, w, h).to_rgba8().save_with_format(to, image::ImageFormat::Png)?;
    Ok(true)
}

/// After an edit, keeps only what was painted: the edit inside the painted area, with a soft edge,
/// and the original everywhere else. White in the mask means change. When the edit was made on a part of the
/// picture (see [`painted_crop`]), it is put back where that part came from.
pub fn keep_outside(original: &Path, edited: &Path, mask: &Path) -> Result<()> {
    use image::{Rgba, RgbaImage, imageops};
    let before = open_image(original)?.to_rgba8();
    let (w, h) = before.dimensions();
    let painted = open_image(mask)?.to_luma8();
    let edit = open_image(edited)?.to_rgba8();
    let mut after = match painted_crop((w, h), &painted) {
        Some((x, y, cw, ch)) => {
            let mut whole = before.clone();
            imageops::replace(&mut whole, &imageops::resize(&edit, cw, ch, imageops::FilterType::Lanczos3), i64::from(x), i64::from(y));
            whole
        }
        None => imageops::resize(&edit, w, h, imageops::FilterType::Lanczos3),
    };
    let soft = (w.max(h) as f32 / 250.0).max(1.5);
    let m = imageops::blur(&imageops::resize(&painted, w, h, imageops::FilterType::Triangle), soft);
    if m.pixels().all(|p| p[0] < 8) {
        anyhow::bail!("nothing was painted");
    }
    match_tone(&before, &mut after, &m);
    let out = RgbaImage::from_fn(w, h, |x, y| {
        let k = f32::from(m.get_pixel(x, y)[0]) / 255.0;
        let (p, q) = (before.get_pixel(x, y), after.get_pixel(x, y));
        Rgba(std::array::from_fn(|i| (f32::from(p[i]) * (1.0 - k) + f32::from(q[i]) * k).round() as u8))
    });
    out.save_with_format(edited, image::ImageFormat::Png)?;
    Ok(())
}

fn hash_of(path: &Path) -> Result<(String, u64)> {
    let (mut f, mut h, mut buf, mut n) = (std::fs::File::open(path)?, Sha256::new(), vec![0u8; 1 << 20], 0);
    loop {
        match f.read(&mut buf)? {
            0 => break,
            k => {
                h.update(&buf[..k]);
                n += k as u64;
            }
        }
    }
    Ok((h.finalize().iter().take(16).map(|b| format!("{b:02x}")).collect(), n))
}
fn length(said: &str) -> Option<f64> {
    let t = said.split("Duration: ").nth(1)?.split(',').next()?;
    t.split(':').try_fold(0.0, |sum, x| Some(sum * 60.0 + x.trim().parse::<f64>().ok()?))
}
fn size(said: &str) -> Option<(u32, u32)> {
    let line = said.lines().find(|l| l.contains("Video:"))?;
    line.split([' ', ',']).find_map(|w| {
        let (a, b) = w.split_once('x')?;
        Some((a.parse().ok().filter(|n| *n > 15)?, b.parse().ok()?))
    })
}
/// The loudest moment in each slice, scaled so quiet recordings are still visible.
fn peaks(pcm: &[u8], n: usize) -> Vec<f32> {
    let loud: Vec<f32> = pcm.as_chunks::<2>().0.iter().map(|b| f32::from(i16::from_le_bytes(*b)).abs() / 32768.0).collect();
    if loud.is_empty() {
        return vec![0.05; n];
    }
    let slices: Vec<f32> =
        (0..n).map(|i| loud[i * loud.len() / n..((i + 1) * loud.len() / n).max(i * loud.len() / n + 1).min(loud.len())].iter().copied().fold(0.0, f32::max)).collect();
    let top = slices.iter().copied().fold(0.02, f32::max);
    slices.iter().map(|v| ((v / top).clamp(0.04, 1.0) * 1000.0).round() / 1000.0).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_what_ffmpeg_says() {
        let s = "  Duration: 00:01:02.50, start: 0.0\n  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 832x480, 24 fps";
        assert_eq!((length(s), size(s)), (Some(62.5), Some((832, 480))));
    }
    #[test]
    fn a_waveform_fits_any_length() {
        for n in [0, 1, 50, 4000] {
            let pcm: Vec<u8> = (0..n).flat_map(|i: i32| ((i * 37 % 9000) as i16).to_le_bytes()).collect();
            let p = peaks(&pcm, 180);
            assert!(p.len() == 180 && p.iter().all(|v| (0.0..=1.0).contains(v)));
        }
    }
    #[test]
    fn an_edit_changes_only_where_it_changed() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a.png"), d.path().join("b.png"));
        let base = image::RgbaImage::from_fn(400, 300, |x, y| image::Rgba([(x / 2) as u8, (y / 2) as u8, 120, 255]));
        base.save(&a).unwrap();
        // the edit makes one square red, and also shifts every colour a little, as editing models do
        let mut edit = image::RgbaImage::from_fn(400, 300, |x, y| {
            let p = base.get_pixel(x, y);
            image::Rgba([p[0].saturating_add(6), p[1], p[2].saturating_sub(5), 255])
        });
        for y in 100..160 {
            for x in 200..260 {
                edit.put_pixel(x, y, image::Rgba([230, 20, 20, 255]));
            }
        }
        edit.save(&b).unwrap();
        let share = keep_rest(&a, &b).unwrap();
        let out = image::open(&b).unwrap().to_rgba8();
        assert!(share > 0.01 && share < 0.1, "{share}");
        assert_eq!(out.get_pixel(20, 20), base.get_pixel(20, 20), "far away, the original is back exactly");
        assert_eq!(out.get_pixel(230, 130)[0], 224, "the change itself stays, less the shift of the whole picture");
        // a change of everything is left alone
        image::RgbaImage::from_pixel(400, 300, image::Rgba([10, 10, 40, 255])).save(&b).unwrap();
        assert_eq!(keep_rest(&a, &b).unwrap(), 1.0);
    }
    #[test]
    fn a_small_painted_area_is_edited_up_close() {
        let d = tempfile::tempdir().unwrap();
        let (a, crop, m) = (d.path().join("a.png"), d.path().join("crop.png"), d.path().join("m.png"));
        let base = image::RgbaImage::from_fn(2000, 1500, |x, y| image::Rgba([(x / 8) as u8, (y / 6) as u8, 90, 255]));
        base.save(&a).unwrap();
        // a hand-sized area near the top right, painted on a mask at half size
        let mut mask = image::GrayImage::new(1000, 750);
        for y in 150..200 {
            for x in 750..800 {
                mask.put_pixel(x, y, image::Luma([255]));
            }
        }
        mask.save(&m).unwrap();
        let (x, y, w, h) = painted_crop((2000, 1500), &mask).expect("a crop");
        assert!(x <= 1500 && y <= 300 && x + w >= 1600 && y + h >= 400, "it holds what was painted: {x} {y} {w} {h}");
        assert!(x + w <= 2000 && y + h <= 1500 && w >= 384 && h >= 384, "inside the picture, and not tiny: {x} {y} {w} {h}");
        assert!(w * h * 4 < 2000 * 1500, "much smaller than the picture: {w}x{h}");
        assert!(crop_for_edit(&a, &m, &crop).unwrap());
        assert_eq!(image::image_dimensions(&crop).unwrap(), (w, h));
        // the model gives the part back at its own size, here a single colour
        image::RgbaImage::from_pixel(1024, 1024 * h / w, image::Rgba([250, 10, 10, 255])).save(&crop).unwrap();
        keep_outside(&a, &crop, &m).unwrap();
        let out = image::open(&crop).unwrap().to_rgba8();
        assert_eq!(out.dimensions(), (2000, 1500), "the whole picture comes back");
        assert_eq!(*out.get_pixel(1550, 350), image::Rgba([250, 10, 10, 255]), "inside, the edit");
        for (px, py) in [(10, 10), (1990, 1490), (x.saturating_sub(5), y + 5), (1300, 350), (1550, 520)] {
            assert_eq!(out.get_pixel(px, py), base.get_pixel(px, py), "outside, the original at {px},{py}");
        }
        // most of the picture painted: the whole picture is edited, as before
        let mut most = image::GrayImage::new(100, 100);
        for y in 10..90 {
            for x in 10..90 {
                most.put_pixel(x, y, image::Luma([255]));
            }
        }
        assert_eq!(painted_crop((2000, 1500), &most), None);
        assert_eq!(painted_crop((2000, 1500), &image::GrayImage::new(10, 10)), None, "nothing painted");
    }

    #[test]
    fn only_the_painted_part_changes() {
        let d = tempfile::tempdir().unwrap();
        let (a, b, m) = (d.path().join("a.png"), d.path().join("b.png"), d.path().join("m.png"));
        image::RgbaImage::from_pixel(300, 200, image::Rgba([10, 20, 30, 255])).save(&a).unwrap();
        image::RgbaImage::from_pixel(300, 200, image::Rgba([200, 100, 50, 255])).save(&b).unwrap();
        // painted at a smaller size, as a window may send it
        let mut mask = image::GrayImage::new(150, 100);
        for y in 30..70 {
            for x in 50..100 {
                mask.put_pixel(x, y, image::Luma([255]));
            }
        }
        mask.save(&m).unwrap();
        keep_outside(&a, &b, &m).unwrap();
        let out = image::open(&b).unwrap().to_rgba8();
        assert_eq!(*out.get_pixel(5, 5), image::Rgba([10, 20, 30, 255]), "outside, the original");
        assert_eq!(*out.get_pixel(150, 100), image::Rgba([200, 100, 50, 255]), "inside, the edit");
        // an edit that also brightens everything a little: the brightening is taken away, the change stays
        let base = image::RgbaImage::from_fn(300, 200, |x, _| image::Rgba([(x / 3) as u8 + 40, 90, 120, 255]));
        base.save(&a).unwrap();
        let mut edit = image::RgbaImage::from_fn(300, 200, |x, y| {
            let p = base.get_pixel(x, y);
            image::Rgba([p[0] + 14, p[1] + 14, p[2] + 14, 255])
        });
        for y in 80..120 {
            for x in 30..60 {
                edit.put_pixel(x, y, image::Rgba([20, 60, 250, 255]));
            }
        }
        edit.save(&b).unwrap();
        let mut mask = image::GrayImage::new(300, 200);
        for y in 0..200 {
            for x in 0..150 {
                mask.put_pixel(x, y, image::Luma([255]));
            }
        }
        mask.save(&m).unwrap();
        keep_outside(&a, &b, &m).unwrap();
        let out = image::open(&b).unwrap().to_rgba8();
        let near = |x: u32, y: u32| (0..3).all(|i| (i32::from(out.get_pixel(x, y)[i]) - i32::from(base.get_pixel(x, y)[i])).abs() <= 1);
        assert!(near(100, 20) && near(140, 190), "the unchanged parts of the painted area match the original, so no seam");
        assert_eq!(out.get_pixel(45, 100)[2], 236, "the change itself stays, less the shift");
        image::GrayImage::new(10, 10).save(&m).unwrap();
        assert!(keep_outside(&a, &b, &m).is_err(), "an empty mask is refused");
    }
    #[test]
    fn knows_its_file_types() {
        assert_eq!(type_of("Chair.GLB").map(|t| t.1), Some("3d"));
        assert!(type_of("virus.exe").is_none() && type_of("noext").is_none());
    }
}
