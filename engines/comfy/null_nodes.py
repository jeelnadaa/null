"""null's own ComfyUI nodes. null writes this file into ComfyUI's custom_nodes folder each time it starts the engine."""
import torch


class NullAudioPart:
    """Marks the part of a recording to make again. The sampler then redraws only that part,
    with a soft edge, and keeps the rest as it was."""

    @classmethod
    def INPUT_TYPES(cls):
        number = lambda d: ("FLOAT", {"default": d, "min": 0.0, "max": 10000.0, "step": 0.01})
        return {"required": {"samples": ("LATENT",), "start": number(0.0), "end": number(0.0), "seconds": number(10.0), "fade": number(0.4)}}

    RETURN_TYPES = ("LATENT",)
    FUNCTION = "mark"
    CATEGORY = "null"

    def mark(self, samples, start, end, seconds, fade):
        x = samples["samples"]
        n = x.shape[-1]
        if x.dim() != 3 or end <= start or seconds <= 0:
            raise ValueError("NullAudioPart needs an audio latent and a part that ends after it starts")
        t = torch.arange(n, dtype=torch.float32) * (seconds / n)
        fade = max(fade, 1e-3)
        rise = ((t - (start - fade)) / fade).clamp(0, 1)
        fall = (((end + fade) - t) / fade).clamp(0, 1)
        mask = torch.minimum(rise, fall).reshape(1, 1, n)
        out = samples.copy()
        out["noise_mask"] = mask
        return (out,)


NODE_CLASS_MAPPINGS = {"NullAudioPart": NullAudioPart}
NODE_DISPLAY_NAME_MAPPINGS = {"NullAudioPart": "Part of a recording (null)"}
