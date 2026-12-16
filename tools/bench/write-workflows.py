"""Writes registry/workflows/*.json: ComfyUI graphs in API form. "$name" is replaced by a parameter at run time.
`stages` says which node does which visible stage, so progress is shown in the right place. Nodes are listed in run order."""
import json, pathlib
out = pathlib.Path(__file__).resolve().parents[2] / "registry/workflows"
def n(cls, title=None, **inputs): return {"class_type": cls, "inputs": inputs}
def wf(id, model, params, stages, output, graph): (out / f"{id}.json").write_text(json.dumps({"id": id, "engine": "comfy", "model": model, "params": params, "stages": stages, "output": output, "graph": graph}, indent=1) + "\n", encoding="utf-8", newline="\n")
S = lambda id, label, unit=None, *nodes: {"id": id, "label": label, **({"unit": unit} if unit else {}), "nodes": list(nodes)}

wf("image.generate@z-image-turbo", "z-image-turbo", {"prompt": "", "seed": 1, "width": 1024, "height": 1024, "steps": 8},
   [S("load", "Loading into memory", None, "clip", "text", "unet"), S("generate", "Weaving the image", "steps", "sample"), S("decode", "Finishing", None, "vae", "decode"), S("save", "Saving", None, "save")], {"node": "save", "kind": "image"}, {
    "clip": n("CLIPLoader", clip_name="qwen_3_4b_fp8_mixed.safetensors", type="lumina2", device="default"), "text": n("CLIPTextEncode", clip=["clip", 0], text="$prompt"), "zero": n("ConditioningZeroOut", conditioning=["text", 0]),
    "unet": n("UNETLoader", unet_name="z_image_turbo_int8_convrot.safetensors", weight_dtype="default"), "shift": n("ModelSamplingAuraFlow", model=["unet", 0], shift=3), "latent": n("EmptySD3LatentImage", width="$width", height="$height", batch_size=1),
    "sample": n("KSampler", model=["shift", 0], positive=["text", 0], negative=["zero", 0], latent_image=["latent", 0], seed="$seed", steps="$steps", cfg=1, sampler_name="res_multistep", scheduler="simple", denoise=1),
    "vae": n("VAELoader", vae_name="flux1-ae.safetensors"), "decode": n("VAEDecode", samples=["sample", 0], vae=["vae", 0]), "save": n("SaveImage", images=["decode", 0], filename_prefix="$job")})

wf("image.cutout@birefnet-v2", "birefnet-v2", {"image": ""},
   [S("load", "Loading into memory", None, "image", "model"), S("generate", "Finding the subject", None, "mask", "invert", "join"), S("save", "Saving", None, "save")], {"node": "save", "kind": "image"}, {
    "image": n("LoadImage", image="$image"), "model": n("LoadBackgroundRemovalModel", bg_removal_name="birefnet_v2_dis5k_bf16.safetensors"), "mask": n("RemoveBackground", bg_removal_model=["model", 0], image=["image", 0], resolution=1024),
    "invert": n("InvertMask", mask=["mask", 0]), "join": n("JoinImageWithAlpha", image=["image", 0], alpha=["invert", 0]), "save": n("SaveImage", images=["join", 0], filename_prefix="$job")})

NEG = "blurry, static, worst quality, low quality, jpeg artifacts, subtitles, watermark, text, overexposed, deformed, extra fingers, bad hands, messy background"
def wan(id, image): 
    g = {"clip": n("CLIPLoader", clip_name="umt5_xxl_int8_convrot.safetensors", type="wan", device="default"), "text": n("CLIPTextEncode", clip=["clip", 0], text="$prompt"), "neg": n("CLIPTextEncode", clip=["clip", 0], text="$negative"), "vae": n("VAELoader", vae_name="wan2.2_vae.safetensors"),
         "latent": n("Wan22ImageToVideoLatent", vae=["vae", 0], width="$width", height="$height", length="$frames", batch_size=1, **({"start_image": ["image", 0]} if image else {})), "unet": n("UnetLoaderGGUF", unet_name="Wan2.2-TI2V-5B-Q8_0.gguf"), "shift": n("ModelSamplingSD3", model=["unet", 0], shift=8), "fast": n("EasyCache", model=["shift", 0], reuse_threshold="$reuse", start_percent=0.15, end_percent=0.95, verbose=False),
         "sample": n("KSampler", model=["fast", 0], positive=["text", 0], negative=["neg", 0], latent_image=["latent", 0], seed="$seed", steps="$steps", cfg=5, sampler_name="uni_pc", scheduler="simple", denoise=1),
         "decode": n("VAEDecodeTiled", samples=["sample", 0], vae=["vae", 0], tile_size=256, overlap=64, temporal_size=32, temporal_overlap=8), "video": n("CreateVideo", images=["decode", 0], fps=24), "save": n("SaveVideo", video=["video", 0], filename_prefix="$job", format="mp4", codec="h264")}
    if image: g["image"] = n("LoadImage", image="$image")
    wf(id, "wan-2.2-5b", {"prompt": "", "negative": NEG, "seed": 1, "width": 832, "height": 480, "frames": 81, "steps": 20, "reuse": 0.2, **({"image": ""} if image else {})},
       [S("load", "Loading into memory", None, "clip", "text", "neg", "vae", "latent", "unet", "shift", "fast"), S("generate", "Weaving frames", "steps", "sample"), S("decode", "Turning it into frames", None, "decode"), S("save", "Encoding the video", None, "video", "save")], {"node": "save", "kind": "video"}, g)
wan("video.generate@wan-2.2-5b", False); wan("video.animate@wan-2.2-5b", True)

wf("video.interpolate@rife", "rife", {"video": "", "times": 2, "fps": 48},
   [S("load", "Loading into memory", None, "video", "parts", "model"), S("generate", "Adding frames", "frames", "more"), S("save", "Encoding the video", None, "join", "save")], {"node": "save", "kind": "video"}, {
    "video": n("LoadVideo", file="$video"), "parts": n("GetVideoComponents", video=["video", 0]), "model": n("FrameInterpolationModelLoader", model_name="rife_v4.26_heavy.safetensors"), "more": n("FrameInterpolate", interp_model=["model", 0], images=["parts", 0], multiplier="$times"),
    "join": n("CreateVideo", images=["more", 0], audio=["parts", 1], fps="$fps"), "save": n("SaveVideo", video=["join", 0], filename_prefix="$job", format="mp4", codec="h264")})

wf("audio.effects@stable-audio-3-sfx", "stable-audio-3-sfx", {"prompt": "", "seed": 1, "seconds": 8, "steps": 8},
   [S("load", "Loading into memory", None, "ckpt", "clip", "text", "neg"), S("generate", "Shaping the sound", "steps", "sample"), S("decode", "Finishing", None, "decode"), S("save", "Saving", None, "save")], {"node": "save", "kind": "audio"}, {
    "ckpt": n("CheckpointLoaderSimple", ckpt_name="stable_audio_3_small_sfx.safetensors"), "clip": n("CLIPLoader", clip_name="t5gemma_b_b_ul2.safetensors", type="stable_audio", device="default"), "text": n("CLIPTextEncode", clip=["clip", 0], text="$prompt"), "neg": n("CLIPTextEncode", clip=["clip", 0], text=""),
    "latent": n("EmptyLatentAudio", seconds="$seconds", batch_size=1), "sample": n("KSampler", model=["ckpt", 0], positive=["text", 0], negative=["neg", 0], latent_image=["latent", 0], seed="$seed", steps="$steps", cfg=1, sampler_name="lcm", scheduler="simple", denoise=1),
    "decode": n("VAEDecodeAudio", samples=["sample", 0], vae=["ckpt", 2]), "save": n("SaveAudioMP3", audio=["decode", 0], filename_prefix="$job", quality="V0")})

def ks(model, pos, neg, latent, steps, cfg, sched): return n("KSampler", model=[model, 0], positive=pos, negative=neg, latent_image=latent, seed="$seed", steps=steps, cfg=cfg, sampler_name="euler", scheduler=sched, denoise=1)
def trellis(id, fine, params): wf(id, "trellis-2", {"image": "", "seed": 1, **({"resolution": 1024} if fine else {}), **params},
   [S("load", "Loading into memory", None, "image", "bg", "mask", "crop", "vision", "cond", "unet", "shape_vae"), S("points", "Finding the shape", "steps", "s1", "voxel"), S("surface", "Winding the surface", "steps", *(["stage2", "s2", "up", "s3", "shape"] if fine else ["stage2", "s2", "shape"])),
    S("material", "Adding materials", "steps", "stage4", "s4", "tex_vae", "colours"), S("bake", "Baking textures", None, "remesh", "fewer", "smooth", "uv", "maps", "normal", "ao", "apply"), S("save", "Saving", None, "file", "save")], {"node": "save", "kind": "3d"}, {
    "image": n("LoadImage", image="$image"), "bg": n("LoadBackgroundRemovalModel", bg_removal_name="birefnet_v2_dis5k_bf16.safetensors"), "mask": n("RemoveBackground", bg_removal_model=["bg", 0], image=["image", 0], resolution=1024),
    "crop": n("ImageCropToMask", images=["image", 0], masks=["mask", 0], width=1024, height=1024, pad_factor=1.1, grow_mask=0, background="#000000"), "vision": n("CLIPVisionLoader", clip_name="dino_v3_L_naf_fp32.safetensors"), "cond": n("Trellis2Conditioning", clip_vision_model=["vision", 0], image=["crop", 0]),
    "unet": n("UNETLoader", unet_name="trellis_2_int8_convrot.safetensors", weight_dtype="default"), "shape_vae": n("VAELoader", vae_name="trellis_2_shape_vae_bf16.safetensors"), "tex_vae": n("VAELoader", vae_name="trellis_2_texture_vae_bf16.safetensors"),
    "m1a": n("CFGOverride", model=["unet", 0], cfg=1, start_percent=0.667, end_percent=1), "m1b": n("RescaleCFG", model=["m1a", 0], multiplier=0.7), "m1": n("ModelSamplingSD3", model=["m1b", 0], shift=5), "m2a": n("CFGOverride", model=["unet", 0], cfg=1, start_percent=0.769, end_percent=1), "m2": n("RescaleCFG", model=["m2a", 0], multiplier=0.5),
    "empty": n("EmptyTrellis2LatentStructure", batch_size=1), "s1": ks("m1", ["cond", 0], ["cond", 1], ["empty", 0], 12, 7.5, "normal"), "voxel": n("VaeDecodeStructureTrellis2", samples=["s1", 0], vae=["shape_vae", 0], resolution="32"),
    "stage2": n("Trellis2ShapeStage", positive=["cond", 0], negative=["cond", 1], voxel=["voxel", 0]), "s2": ks("m2", ["stage2", 0], ["stage2", 1], ["stage2", 2], 20, 7.5, "normal"),
    **({"up": n("Trellis2UpsampleStage", positive=["stage2", 0], negative=["stage2", 1], shape_latent=["s2", 0], vae=["shape_vae", 0], target_resolution="$resolution"), "s3": ks("m2", ["up", 0], ["up", 1], ["up", 2], 12, 7.5, "simple")} if fine else {}), "shape": n("VaeDecodeShapeTrellis", samples=["s3" if fine else "s2", 0], vae=["shape_vae", 0]),
    "stage4": n("Trellis2TextureStage", positive=["up" if fine else "stage2", 0], negative=["up" if fine else "stage2", 1], shape_latent=["s3" if fine else "s2", 0]), "s4": ks("unet", ["stage4", 0], ["stage4", 1], ["stage4", 2], 12, 1, "normal"), "colours": n("VaeDecodeTextureTrellis", samples=["s4", 0], vae=["tex_vae", 0], shape_subdivides=["shape", 1]),
    "remesh": n("RemeshMesh", mesh=["shape", 0], resolution=512, sign_mode="solid", **{"sign_mode.fill": 20, "sign_mode.qef": False}, band=1, project_back=0, fix_poles=False, smooth_iters=20, drop_small_components=0.01, precluster_max_verts=20000000),
    "fewer": n("DecimateMesh", mesh=["remesh", 0], target_face_count="$triangles", placement_mode="midpoint"), "smooth": n("MeshSmoothNormals", mesh=["fewer", 0], crease_angle=180), "uv": n("UnwrapMesh", mesh=["smooth", 0], segmenter="pec", resolution="$texture", padding=1, weld_distance=0.0002),
    "maps": n("BakeTextureFromVoxel", mesh=["uv", 0], voxel_colors=["colours", 0], reference_mesh=["shape", 0], texture_size="$texture"), "normal": n("BakeNormalMapFromMesh", low_poly=["uv", 0], high_poly=["remesh", 0], resolution="$texture", cage_distance=0.05, ignore_backfaces=True),
    "ao": n("BakeAmbientOcclusion", low_poly=["uv", 0], high_poly=["remesh", 0], resolution=1024, samples=64, max_distance=0.71, strength=1, bias=0.01), "apply": n("ApplyTextureToMesh", mesh=["uv", 0], base_color=["maps", 0], metallic=["maps", 1], roughness=["maps", 2], occlusion=["ao", 0], normal_map=["normal", 0]),
    "last": n("MeshSmoothNormals", mesh=["apply", 0], crease_angle=180), "file": n("MeshToFile3D", mesh=["last", 0]), "save": n("SaveGLB", mesh=["file", 0], filename_prefix="$job")})
trellis("3d.create@trellis-2", False, {"triangles": 120000, "texture": 2048}); trellis("3d.create@trellis-2.maximum", True, {"triangles": 300000, "texture": 4096})

wf("image.edit@flux-2-klein-4b", "flux-2-klein-4b", {"prompt": "", "seed": 1, "image": "", "megapixels": 1.0, "steps": 4},
   [S("load", "Loading into memory", None, "clip", "text", "vae", "image", "size", "known", "unet"), S("generate", "Changing the image", "steps", "sample"), S("decode", "Finishing", None, "decode"), S("save", "Saving", None, "save")], {"node": "save", "kind": "image"}, {
    "clip": n("CLIPLoader", clip_name="qwen_3_4b_fp4_flux2.safetensors", type="flux2", device="default"), "text": n("CLIPTextEncode", clip=["clip", 0], text="$prompt"), "zero": n("ConditioningZeroOut", conditioning=["text", 0]), "vae": n("VAELoader", vae_name="flux2-vae.safetensors"),
    "image": n("LoadImage", image="$image"), "size": n("ImageScaleToTotalPixels", image=["image", 0], upscale_method="lanczos", megapixels="$megapixels", resolution_steps=16), "dims": n("GetImageSize", image=["size", 0]), "known": n("VAEEncode", pixels=["size", 0], vae=["vae", 0]),
    "pos": n("ReferenceLatent", conditioning=["text", 0], latent=["known", 0]), "neg": n("ReferenceLatent", conditioning=["zero", 0], latent=["known", 0]), "unet": n("UnetLoaderGGUF", unet_name="flux-2-klein-4b-Q8_0.gguf"), "guide": n("CFGGuider", model=["unet", 0], positive=["pos", 0], negative=["neg", 0], cfg=1),
    "noise": n("RandomNoise", noise_seed="$seed"), "sampler": n("KSamplerSelect", sampler_name="euler"), "sigmas": n("Flux2Scheduler", steps="$steps", width=["dims", 0], height=["dims", 1]), "latent": n("EmptyFlux2LatentImage", width=["dims", 0], height=["dims", 1], batch_size=1),
    "sample": n("SamplerCustomAdvanced", noise=["noise", 0], guider=["guide", 0], sampler=["sampler", 0], sigmas=["sigmas", 0], latent_image=["latent", 0]), "decode": n("VAEDecode", samples=["sample", 0], vae=["vae", 0]), "save": n("SaveImage", images=["decode", 0], filename_prefix="$job")})

wf("image.upscale@real-esrgan", "real-esrgan", {"image": "", "scale": 1.0},
   [S("load", "Loading into memory", None, "image", "model"), S("generate", "Sharpening tiles", "tiles", "more"), S("save", "Saving", None, "fit", "save")], {"node": "save", "kind": "image"}, {
    "image": n("LoadImage", image="$image"), "model": n("UpscaleModelLoader", model_name="RealESRGAN_x4plus.safetensors"), "more": n("ImageUpscaleWithModel", upscale_model=["model", 0], image=["image", 0]),
    "fit": n("ImageScaleBy", image=["more", 0], upscale_method="lanczos", scale_by="$scale"), "save": n("SaveImage", images=["fit", 0], filename_prefix="$job")})

wf("audio.music@ace-step-1.5", "ace-step-1.5", {"prompt": "", "lyrics": "[Instrumental]", "seed": 1, "seconds": 30, "steps": 50, "bpm": 110, "key": "C major", "language": "en"},
   [S("load", "Loading into memory", None, "clip"), S("plan", "Writing the score", "notes", "text"), S("generate", "Composing", "steps", "unet", "sample"), S("decode", "Finishing", None, "vae", "decode"), S("save", "Saving", None, "save")], {"node": "save", "kind": "audio"}, {
    "clip": n("DualCLIPLoader", clip_name1="qwen_0.6b_ace15.safetensors", clip_name2="qwen_1.7b_ace15.safetensors", type="ace", device="default"),
    "text": n("TextEncodeAceStepAudio1.5", clip=["clip", 0], tags="$prompt", lyrics="$lyrics", seed="$seed", bpm="$bpm", duration="$seconds", timesignature="4", language="$language", keyscale="$key", generate_audio_codes=True, cfg_scale=2, temperature=0.85, top_p=0.9, top_k=0, min_p=0),
    "zero": n("ConditioningZeroOut", conditioning=["text", 0]), "unet": n("UNETLoader", unet_name="acestep_v1.5_sft.safetensors", weight_dtype="default"), "shift": n("ModelSamplingAuraFlow", model=["unet", 0], shift=3), "latent": n("EmptyAceStep1.5LatentAudio", seconds="$seconds", batch_size=1),
    "sample": n("KSampler", model=["shift", 0], positive=["text", 0], negative=["zero", 0], latent_image=["latent", 0], seed="$seed", steps="$steps", cfg=7, sampler_name="euler", scheduler="simple", denoise=1),
    "vae": n("VAELoader", vae_name="ace_1.5_vae.safetensors"), "decode": n("VAEDecodeAudio", samples=["sample", 0], vae=["vae", 0]), "save": n("SaveAudioMP3", audio=["decode", 0], filename_prefix="$job", quality="V0")})


def klein3(id, edit):
    g = {"clip": n("CLIPLoader", clip_name="qwen3vl_4b_fp8_scaled.safetensors", type="flux3", device="default"), "text": n("CLIPTextEncode", clip=["clip", 0], text="$prompt"), "zero": n("ConditioningZeroOut", conditioning=["text", 0]),
         "vae": n("VAELoader", vae_name="flux2-vae.safetensors"), "unet": n("UnetLoaderGGUF", unet_name="flux-3-image-klein-Q8_0.gguf"),
         "decode": n("VAEDecode", samples=["sample", 0], vae=["vae", 0]), "save": n("SaveImage", images=["decode", 0], filename_prefix="$job")}
    if edit:
        # the picture is a reference: the result keeps its size, and the model changes only what the words ask for
        g |= {"image": n("LoadImage", image="$image"), "ref": n("ReferenceMultiLatent", positive=["text", 0], negative=["zero", 0], vae=["vae", 0], resolution="resize", **{"resolution.megapixels": "$megapixels", "images.image0": ["image", 0]}),
              "sample": n("KSampler", model=["unet", 0], positive=["ref", 0], negative=["ref", 1], latent_image=["ref", 2], seed="$seed", steps="$steps", cfg=1, sampler_name="euler", scheduler="simple", denoise=1)}
        params, load = {"prompt": "", "seed": 1, "image": "", "megapixels": 1.0, "steps": 16}, ["clip", "text", "zero", "vae", "image", "ref", "unet"]
    else:
        g |= {"latent": n("EmptyFlux2LatentImage", width="$width", height="$height", batch_size=1),
              "sample": n("KSampler", model=["unet", 0], positive=["text", 0], negative=["zero", 0], latent_image=["latent", 0], seed="$seed", steps="$steps", cfg=1, sampler_name="euler", scheduler="simple", denoise=1)}
        params, load = {"prompt": "", "seed": 1, "width": 1024, "height": 1024, "steps": 16}, ["clip", "text", "zero", "vae", "latent", "unet"]
    wf(id, "flux-3-klein", params, [S("load", "Loading into memory", None, *load), S("generate", "Changing the image" if edit else "Weaving the image", "steps", "sample"), S("decode", "Finishing", None, "decode"), S("save", "Saving", None, "save")], {"node": "save", "kind": "image"}, g)
klein3("image.edit@flux-3-klein", True); klein3("image.generate@flux-3-klein", False)


# ---------------------------------------------------------------------- revisions: change a little, keep the rest
def from_file(id): return json.loads((out / f"{id}.json").read_text(encoding="utf-8"))

# video: the clip is the starting point, and "change" says how far the model may move away from it
wf("video.revise@wan-2.2-5b", "wan-2.2-5b", {"prompt": "", "negative": NEG, "seed": 1, "video": "", "width": 832, "height": 480, "frames": 49, "steps": 20, "change": 0.45, "fps": 24, "start": 0, "reuse": 0.2},
   [S("load", "Loading into memory", None, "clip", "text", "neg", "vae", "unet", "shift", "fast"), S("read", "Reading the clip", None, "video", "parts", "fit", "some", "known"), S("generate", "Weaving frames", "steps", "sample"), S("decode", "Turning it into frames", None, "decode"), S("save", "Encoding the video", None, "join", "save")], {"node": "save", "kind": "video"}, {
    "clip": n("CLIPLoader", clip_name="umt5_xxl_int8_convrot.safetensors", type="wan", device="default"), "text": n("CLIPTextEncode", clip=["clip", 0], text="$prompt"), "neg": n("CLIPTextEncode", clip=["clip", 0], text="$negative"), "vae": n("VAELoader", vae_name="wan2.2_vae.safetensors"),
    "video": n("LoadVideo", file="$video"), "parts": n("GetVideoComponents", video=["video", 0]), "fit": n("ImageScale", image=["parts", 0], upscale_method="lanczos", width="$width", height="$height", crop="center"),
    "some": n("ImageFromBatch", image=["fit", 0], batch_index="$start", length="$frames"), "known": n("VAEEncode", pixels=["some", 0], vae=["vae", 0]), "unet": n("UnetLoaderGGUF", unet_name="Wan2.2-TI2V-5B-Q8_0.gguf"), "shift": n("ModelSamplingSD3", model=["unet", 0], shift=8), "fast": n("EasyCache", model=["shift", 0], reuse_threshold="$reuse", start_percent=0.15, end_percent=0.95, verbose=False),
    "sample": n("KSampler", model=["fast", 0], positive=["text", 0], negative=["neg", 0], latent_image=["known", 0], seed="$seed", steps="$steps", cfg=5, sampler_name="uni_pc", scheduler="simple", denoise="$change"),
    "decode": n("VAEDecodeTiled", samples=["sample", 0], vae=["vae", 0], tile_size=256, overlap=64, temporal_size=32, temporal_overlap=8), "join": n("CreateVideo", images=["decode", 0], fps="$fps"), "save": n("SaveVideo", video=["join", 0], filename_prefix="$job", format="mp4", codec="h264")})

# music: the recording is encoded and partly redrawn, so melody and timing stay
music = from_file("audio.music@ace-step-1.5")
g = dict(music["graph"]); g["audio"] = n("LoadAudio", audio="$audio"); g["vae"] = n("VAELoader", vae_name="ace_1.5_vae.safetensors"); g["known"] = n("VAEEncodeAudio", audio=["audio", 0], vae=["vae", 0])
g["sample"] = {**g["sample"], "inputs": {**g["sample"]["inputs"], "latent_image": ["known", 0], "denoise": "$change"}}; g.pop("latent")
wf("audio.revise@ace-step-1.5", "ace-step-1.5", {**music["params"], "audio": "", "change": 0.35, "lyrics": "[Instrumental]"},
   [S("load", "Loading into memory", None, "clip", "audio", "vae", "known"), S("plan", "Writing the score", "notes", "text"), S("generate", "Composing", "steps", "unet", "sample"), S("decode", "Finishing", None, "decode"), S("save", "Saving", None, "save")], music["output"], g)

effects = from_file("audio.effects@stable-audio-3-sfx")
g = dict(effects["graph"]); g["audio"] = n("LoadAudio", audio="$audio"); g["known"] = n("VAEEncodeAudio", audio=["audio", 0], vae=["ckpt", 2])
g["sample"] = {**g["sample"], "inputs": {**g["sample"]["inputs"], "latent_image": ["known", 0], "denoise": "$change"}}; g.pop("latent")
wf("audio.revise@stable-audio-3-sfx", "stable-audio-3-sfx", {"prompt": "", "seed": 1, "steps": 8, "audio": "", "change": 0.4},
   [S("load", "Loading into memory", None, "ckpt", "clip", "text", "neg", "audio", "known"), S("generate", "Shaping the sound", "steps", "sample"), S("decode", "Finishing", None, "decode"), S("save", "Saving", None, "save")], effects["output"], g)

def part_of(id):
    w = from_file(id); g = dict(w["graph"])
    g["part"] = n("NullAudioPart", samples=["known", 0], start="$start", end="$end", seconds="$seconds", fade=0.4)
    g["sample"] = {**g["sample"], "inputs": {**g["sample"]["inputs"], "latent_image": ["part", 0]}}
    stages = [{**s, "nodes": s["nodes"] + ["part"]} if s["id"] == "load" else s for s in w["stages"]]
    wf(f"{id}.part", w["model"], {**w["params"], "start": 0, "end": 0, "seconds": 10}, stages, w["output"], g)
part_of("audio.revise@ace-step-1.5"); part_of("audio.revise@stable-audio-3-sfx")

# 3D: change the picture the model was made from, then build it again the same way
edit, model = from_file("image.edit@flux-3-klein"), from_file("3d.create@trellis-2")
g = {f"e_{k}": v for k, v in json.loads(json.dumps(edit["graph"]).replace('["', '["e_')).items() if k not in ("save",)}
g.update(model["graph"]); g["image"] = {"class_type": "VAEDecode", "inputs": {"samples": ["e_sample", 0], "vae": ["e_vae", 0]}}; g.pop("e_decode")
g["picture"] = {"class_type": "SaveImage", "inputs": {"images": ["image", 0], "filename_prefix": "null/picture"}}  # kept in the library, so the next change starts from it
stages = [S("load", "Loading into memory", None, "e_clip", "e_text", "e_zero", "e_vae", "e_image", "e_ref", "e_unet"), S("edit", "Changing the picture", "steps", "e_sample", "image", "picture")] + [s for s in model["stages"] if s["id"] != "load"]
stages.insert(2, {**model["stages"][0], "id": "load2", "label": "Loading the 3D model"})
wf("3d.revise@trellis-2", "trellis-2", {**model["params"], "image": "", "prompt": "", "steps": 16, "megapixels": 1.0}, stages, model["output"], g)

print(sorted(p.name for p in out.iterdir()))
