//! Understanding what someone asks for, when the window's word rules are not sure what it is.
//! A small language model on the processor picks the task from the ones that fit. It never uses the graphics card,
//! so it answers while a job runs, and it is only used once it was downloaded.
use crate::{Core, capabilities, capabilities::Engine, engines::llama::Llama};
use anyhow::Result;
use std::time::{Duration, Instant};

/// The model that understands requests: Qwen3.5 2B, about a second an answer on the processor.
pub const MODEL: &str = "qwen3.5-2b";
/// It gives its memory back after this long without a question.
const IDLE: Duration = Duration::from_secs(600);

#[derive(Default)]
pub struct Understanding {
    llama: Option<Llama>,
    used: Option<Instant>,
}

/// What each task is, in the words a small model sorts best by. Measured on 44 everyday requests: 43 right.
fn hint(id: &str) -> Option<&'static str> {
    Some(match id {
        "image.generate" => "a picture, photo, drawing, painting, logo, poster or sticker",
        "video.generate" => "a moving clip: a scene, shot, timelapse, slow motion, animation",
        "audio.speak" => "the given words read aloud by a voice: narrate, say, read out, voice message",
        "audio.song" => "music with singing or rap: song, lullaby, vocals",
        "audio.music" => "instrumental music without words: beats, track, piano, loop",
        "audio.effects" => "a sound effect or ambience: rain, thunder, footsteps, crowd, animals, a door",
        "language.chat" => "an answer or text: a question, explanation, poem, story, names, translation",
        "image.edit" => "change something in the picture",
        "image.upscale" => "make the picture larger and sharper",
        "image.cutout" => "remove the background",
        "video.animate" => "make the picture move",
        "3d.create" => "a 3D model from the picture",
        "video.revise" => "change what is in the clip",
        "video.interpolate" => "smoother or slower motion with more frames",
        "audio.revise" => "change how the recording sounds",
        "audio.transcribe" => "write down the words that are spoken",
        "3d.revise" => "change the 3D model's look or shape",
        _ => return None,
    })
}

/// What the model is told: the tasks it may choose from, by their ids. With a file attached, only the tasks for that
/// kind of file, and questions about it; with none, only tasks that make something new.
pub fn brief(attached: Option<&str>) -> (String, Vec<String>) {
    let fits: Vec<&capabilities::Capability> = capabilities::CAPABILITIES
        .iter()
        .filter(|c| match attached {
            Some(kind) => c.needs.as_deref() == Some(kind) || c.id == "language.chat",
            None => c.needs.is_none(),
        })
        .collect();
    let list =
        fits.iter().map(|c| format!("- {}: {}", c.id, hint(&c.id).map_or_else(|| format!("{}. {}", c.label, c.does), String::from))).collect::<Vec<_>>().join("\n");
    let with = match attached {
        Some("image") => " The person attached a picture, and the request is about it.",
        Some("audio") => " The person attached a recording, and the request is about it.",
        Some("video") => " The person attached a clip, and the request is about it.",
        Some("3d") => " The person attached a 3D model, and the request is about it.",
        _ => "",
    };
    (
        format!("You sort requests for an app that makes media.{with} Choose the task the request asks for:\n{list}\n\nReply with the task id only."),
        fits.iter().map(|c| c.id.clone()).collect(),
    )
}

impl Core {
    /// The task a request asks for, chosen by the small model; None when it is not downloaded or cannot answer.
    pub async fn understand(&self, text: &str, attached: Option<&str>) -> Result<Option<String>> {
        if text.trim().is_empty() || !self.downloads.ready(MODEL) || !self.installer.ready(Engine::Llama) {
            return Ok(None);
        }
        let (system, ids) = brief(attached);
        let mut u = self.understanding.lock().await;
        if u.llama.as_mut().is_none_or(|l| !l.serves(MODEL)) {
            u.llama = Some(Llama::open(self, MODEL, 4096, false).await?);
        }
        u.used = Some(Instant::now());
        let words: String = text.chars().take(1500).collect();
        let answer = u.llama.as_ref().expect("just opened").pick(self, &system, &words, &ids).await?;
        Ok(ids.into_iter().find(|id| *id == answer))
    }

    /// Gives the small model's memory back when nobody has asked for a while.
    pub(crate) async fn rest_understanding(self: std::sync::Arc<Self>) {
        loop {
            tokio::time::sleep(Duration::from_secs(60)).await;
            let mut u = self.understanding.lock().await;
            if u.used.is_some_and(|t| t.elapsed() > IDLE)
                && let Some(mut l) = u.llama.take()
            {
                l.stop().await;
                u.used = None;
            }
        }
    }

    pub(crate) async fn stop_understanding(&self) {
        if let Ok(mut u) = tokio::time::timeout(Duration::from_secs(2), self.understanding.lock()).await
            && let Some(mut l) = u.llama.take()
        {
            l.stop().await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_tasks_that_fit_what_is_attached_are_offered() {
        let (_, none) = brief(None);
        assert!(none.contains(&"image.generate".to_string()) && none.contains(&"language.chat".to_string()) && none.contains(&"audio.speak".to_string()));
        assert!(!none.iter().any(|id| id == "image.edit" || id == "video.revise" || id == "audio.transcribe"), "{none:?}");
        let (system, image) = brief(Some("image"));
        assert!(image.contains(&"image.edit".to_string()) && image.contains(&"video.animate".to_string()) && image.contains(&"3d.create".to_string()), "{image:?}");
        assert!(!image.iter().any(|id| id == "audio.transcribe" || id == "video.revise"), "{image:?}");
        assert!(system.contains("attached a picture") && image.contains(&"language.chat".to_string()) && !image.contains(&"image.generate".to_string()));
        // every task that can be offered has words the small model was measured with
        for id in none.iter().chain(&image) {
            assert!(hint(id).is_some(), "{id}");
        }
        let (_, audio) = brief(Some("audio"));
        assert!(audio.contains(&"audio.transcribe".to_string()) && audio.contains(&"audio.revise".to_string()), "{audio:?}");
        // every id offered is a real task
        for id in none.iter().chain(&image).chain(&audio) {
            assert!(capabilities::capability(id).is_some(), "{id}");
        }
    }
}
