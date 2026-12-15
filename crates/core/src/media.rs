//! Work on sound and video files with ffmpeg: making a clip even, joining parts, and putting the untouched
//! parts of a recording back after one part was changed.
use crate::util;
use anyhow::{Result, anyhow, bail};
use std::path::{Path, PathBuf};

/// The sample rate that changed recordings are mixed at.
pub const RATE: u32 = 48_000;

async fn run(ffmpeg: &Path, args: &[&std::ffi::OsStr]) -> Result<Vec<u8>> {
    let out = util::command(ffmpeg).args(["-hide_banner", "-v", "error", "-y"]).args(args).output().await?;
    if !out.status.success() {
        bail!("ffmpeg: {}", String::from_utf8_lossy(&out.stderr).lines().last().unwrap_or("failed"));
    }
    Ok(out.stdout)
}
fn os<S: AsRef<std::ffi::OsStr> + ?Sized>(s: &S) -> &std::ffi::OsStr {
    s.as_ref()
}

/// Whether a file has a sound track.
pub async fn has_audio(ffmpeg: &Path, file: &Path) -> bool {
    let out = util::command(ffmpeg).args(["-hide_banner", "-i"]).arg(file).output().await;
    out.is_ok_and(|o| String::from_utf8_lossy(&o.stderr).contains("Audio:"))
}

/// The clip at exactly 24 frames a second, without sound, so frames and seconds agree for the video model.
pub async fn even_clip(ffmpeg: &Path, from: &Path, to: &Path) -> Result<()> {
    let args = [
        os("-i"),
        from.as_os_str(),
        os("-an"),
        os("-vf"),
        os("fps=24"),
        os("-c:v"),
        os("libx264"),
        os("-preset"),
        os("veryfast"),
        os("-crf"),
        os("12"),
        os("-pix_fmt"),
        os("yuv420p"),
        to.as_os_str(),
    ];
    run(ffmpeg, &args).await.map(|_| ())
}

/// Joins the changed parts of a clip, dropping the frames each part repeats, and puts the original sound back.
pub async fn join_parts(ffmpeg: &Path, parts: &[(PathBuf, usize)], sound: Option<&Path>, to: &Path) -> Result<()> {
    if parts.is_empty() {
        bail!("there are no parts to join");
    }
    let mut args: Vec<std::ffi::OsString> = vec![];
    for (p, _) in parts {
        args.extend(["-i".into(), p.as_os_str().to_owned()]);
    }
    if let Some(s) = sound {
        args.extend(["-i".into(), s.as_os_str().to_owned()]);
    }
    let mut graph = String::new();
    for (i, (_, skip)) in parts.iter().enumerate() {
        graph += &format!("[{i}:v]trim=start_frame={skip},setpts=PTS-STARTPTS,fps=24[v{i}];");
    }
    for i in 0..parts.len() {
        graph += &format!("[v{i}]");
    }
    graph += &format!("concat=n={}:v=1:a=0[v]", parts.len());
    args.extend(["-filter_complex".into(), graph.into(), "-map".into(), "[v]".into()]);
    if sound.is_some() {
        args.extend(["-map".into(), format!("{}:a:0", parts.len()).into(), "-c:a".into(), "aac".into(), "-b:a".into(), "192k".into(), "-shortest".into()]);
    }
    args.extend(["-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart"].map(Into::into));
    args.push(to.as_os_str().to_owned());
    let refs: Vec<&std::ffi::OsStr> = args.iter().map(|a| a.as_os_str()).collect();
    run(ffmpeg, &refs).await.map(|_| ())
}

/// A recording as stereo samples at 48 kHz.
pub async fn samples(ffmpeg: &Path, file: &Path) -> Result<Vec<f32>> {
    let raw = run(ffmpeg, &[os("-i"), file.as_os_str(), os("-ac"), os("2"), os("-ar"), os(&RATE.to_string()), os("-f"), os("f32le"), os("-")]).await?;
    Ok(raw.as_chunks::<4>().0.iter().map(|b| f32::from_le_bytes(*b)).collect())
}

/// Writes stereo samples at 48 kHz as a FLAC file, which loses nothing, so the kept parts stay as they were.
pub async fn write_flac(ffmpeg: &Path, pcm: &[f32], to: &Path) -> Result<()> {
    let raw = to.with_extension("f32");
    tokio::fs::write(&raw, pcm.iter().flat_map(|s| s.to_le_bytes()).collect::<Vec<u8>>()).await?;
    let r = run(
        ffmpeg,
        &[
            os("-f"),
            os("f32le"),
            os("-ar"),
            os(&RATE.to_string()),
            os("-ac"),
            os("2"),
            os("-i"),
            raw.as_os_str(),
            os("-c:a"),
            os("flac"),
            os("-sample_fmt"),
            os("s32"),
            to.as_os_str(),
        ],
    )
    .await;
    let _ = tokio::fs::remove_file(&raw).await;
    r.map(|_| ())
}

/// How much of the changed recording is heard at a moment: none outside the part, all of it inside,
/// with a blend of `fade` seconds at each edge.
pub fn share(t: f64, start: f64, end: f64, fade: f64) -> f32 {
    let rise = ((t - (start - fade)) / fade).clamp(0.0, 1.0);
    let fall = (((end + fade) - t) / fade).clamp(0.0, 1.0);
    // an equal-power curve, so the blend does not dip in loudness
    ((rise.min(fall)) * std::f64::consts::FRAC_PI_2).sin() as f32
}

/// Keeps the original everywhere except between `start` and `end` seconds. Both are stereo at 48 kHz.
/// The result is as long as the original.
pub fn splice(original: &[f32], changed: &[f32], start: f64, end: f64, fade: f64) -> Vec<f32> {
    let mut out = original.to_vec();
    for (i, o) in out.iter_mut().enumerate() {
        let t = (i / 2) as f64 / f64::from(RATE);
        let k = share(t, start, end, fade);
        if k > 0.0 {
            let c = changed.get(i).copied().unwrap_or(*o);
            let keep = ((1.0 - k * k).max(0.0)).sqrt();
            *o = *o * keep + c * k;
        }
    }
    out
}

/// Changes only a part of a recording: everything outside `start`..`end` is taken from the original.
/// The result is written next to `changed` as FLAC, and its path is returned.
pub async fn keep_rest_of_sound(ffmpeg: &Path, original: &Path, changed: &Path, start: f64, end: f64) -> Result<PathBuf> {
    let (a, b) = (samples(ffmpeg, original).await?, samples(ffmpeg, changed).await?);
    if a.is_empty() || b.is_empty() {
        return Err(anyhow!("a recording is empty"));
    }
    let fade = 0.35_f64.min((end - start) / 4.0);
    let out = tokio::task::spawn_blocking(move || splice(&a, &b, start, end, fade)).await?;
    let to = changed.with_extension("flac");
    write_flac(ffmpeg, &out, &to).await?;
    if to != changed {
        let _ = tokio::fs::remove_file(changed).await;
    }
    Ok(to)
}

/// A recording as a mono WAV file, at most `seconds` long, which every voice model can read.
pub async fn voice_sample(ffmpeg: &Path, from: &Path, to: &Path, seconds: f64) -> Result<()> {
    let t = format!("{seconds}");
    run(ffmpeg, &[os("-i"), from.as_os_str(), os("-t"), os(&t), os("-ac"), os("1"), os("-ar"), os("24000"), os("-c:a"), os("pcm_s16le"), to.as_os_str()])
        .await
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_part_changes_and_the_edges_blend() {
        assert_eq!(share(1.0, 5.0, 8.0, 0.3), 0.0);
        assert_eq!(share(6.5, 5.0, 8.0, 0.3), 1.0);
        let mid = share(4.85, 5.0, 8.0, 0.3);
        assert!(mid > 0.6 && mid < 0.8, "half-way into the blend is at equal power: {mid}");
        let n = (RATE as usize) * 2 * 10;
        let (a, b) = (vec![0.5_f32; n], vec![-0.5_f32; n]);
        let out = splice(&a, &b, 4.0, 6.0, 0.25);
        assert_eq!(out.len(), a.len());
        let at = |s: f64| out[(s * f64::from(RATE)) as usize * 2];
        assert_eq!((at(1.0), at(3.0), at(9.0)), (0.5, 0.5, 0.5), "outside the part, the original sample for sample");
        assert!((at(5.0) + 0.5).abs() < 1e-6, "inside, the change");
    }
}
