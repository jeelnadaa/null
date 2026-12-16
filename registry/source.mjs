// Hand-written model list. Run `node registry/build.mjs` to resolve sizes and SHA-256 from the source
// and write registry/models.json, which is what the app and the model manager read.
//
// file: [repo, path, destination]. Destinations are relative to the models folder.
// Files with the same destination are shared and stored once.

const comfy = (repo, path, folder, name) => [repo, path, `comfy/${folder}/${name ?? path.split('/').pop()}`];
const hf = (repo, ...paths) => paths.map((p) => [repo, p, `hf/${repo.replace('/', '--')}/${p}`]);

// Shared parts, defined once
const FLUX2_VAE = comfy('Comfy-Org/Flux-2-Klein-4B', 'split_files/vae/flux2-vae.safetensors', 'vae');
const UMT5 = comfy('Comfy-Org/Wan-2.2', 'split_files/text_encoders/umt5_xxl_int8_convrot.safetensors', 'text_encoders');
const WAN21_VAE = comfy('Comfy-Org/Wan-2.1', 'split_files/vae/wan_2.1_vae.safetensors', 'vae');
const QWEN3VL_4B = comfy('Comfy-Org/Qwen3-VL', 'text_encoders/qwen3vl_4b_fp8_scaled.safetensors', 'text_encoders');
const DINO_H = comfy('Comfy-Org/Direct3D-v3', 'clip_vision/dino_v3_vit_h_bf16.safetensors', 'clip_vision');
const DINO_L_NAF = comfy('Comfy-Org/Pixal3D', 'clip_vision/dino_v3_L_naf_fp32.safetensors', 'clip_vision');
const SHAPE_VAE = comfy('Comfy-Org/TRELLIS.2', 'vae/trellis_2_shape_vae_bf16.safetensors', 'vae');
const TEX_VAE = comfy('Comfy-Org/TRELLIS.2', 'vae/trellis_2_texture_vae_bf16.safetensors', 'vae');
const SD_VAE = hf('stabilityai/sd-vae-ft-mse', 'config.json', 'diffusion_pytorch_model.safetensors');
const SYNCHFORMER = comfy('Kijai/MMAudio_safetensors', 'mmaudio_synchformer_fp16.safetensors', 'mmaudio');

const QWEN_TTS = ['config.json', 'generation_config.json', 'merges.txt', 'model.safetensors', 'preprocessor_config.json',
  'speech_tokenizer/config.json', 'speech_tokenizer/configuration.json', 'speech_tokenizer/model.safetensors',
  'speech_tokenizer/preprocessor_config.json', 'tokenizer_config.json', 'vocab.json'];

// tier: start  = needed for the first engine tests
//       default = the app's chosen model for a capability
//       optional = fallback, challenger or specialist
// licence: open | conditional | region | noncommercial
// written from tools/registry/capabilities.py's KOKORO_VOICES
const VOICES = [
  ["af_alloy", "Alloy", "Woman, American English"],
  ["af_aoede", "Aoede", "Woman, American English"],
  ["af_bella", "Bella", "Woman, American English, lively, one of the clearest"],
  ["af_jessica", "Jessica", "Woman, American English"],
  ["af_kore", "Kore", "Woman, American English"],
  ["af_nicole", "Nicole", "Woman, American English, soft, close to the microphone"],
  ["af_nova", "Nova", "Woman, American English"],
  ["af_river", "River", "Woman, American English"],
  ["af_sarah", "Sarah", "Woman, American English"],
  ["af_sky", "Sky", "Woman, American English"],
  ["am_adam", "Adam", "Man, American English"],
  ["am_echo", "Echo", "Man, American English"],
  ["am_eric", "Eric", "Man, American English"],
  ["am_fenrir", "Fenrir", "Man, American English"],
  ["am_liam", "Liam", "Man, American English"],
  ["am_onyx", "Onyx", "Man, American English"],
  ["am_puck", "Puck", "Man, American English"],
  ["am_santa", "Santa", "Man, American English, jolly"],
  ["bf_alice", "Alice", "Woman, British English"],
  ["bf_isabella", "Isabella", "Woman, British English"],
  ["bf_lily", "Lily", "Woman, British English"],
  ["bm_daniel", "Daniel", "Man, British English"],
  ["bm_fable", "Fable", "Man, British English"],
  ["bm_george", "George", "Man, British English"],
  ["bm_lewis", "Lewis", "Man, British English"],
  ["ef_dora", "Dora", "Woman, Spanish"],
  ["em_alex", "Alex", "Man, Spanish"],
  ["em_santa", "Santa", "Man, Spanish, jolly"],
  ["ff_siwis", "Siwis", "Woman, French"],
  ["hf_beta", "Beta", "Woman, Hindi"],
  ["hm_psi", "Psi", "Man, Hindi"],
  ["if_sara", "Sara", "Woman, Italian"],
  ["im_nicola", "Nicola", "Man, Italian"],
  ["pf_dora", "Dora", "Woman, Brazilian Portuguese"],
  ["pm_alex", "Alex", "Man, Brazilian Portuguese"],
  ["pm_santa", "Santa", "Man, Brazilian Portuguese, jolly"],
  ["zf_xiaobei", "Xiao Bei", "Woman, Chinese"],
  ["zf_xiaoni", "Xiao Ni", "Woman, Chinese"],
  ["zf_xiaoxiao", "Xiao Xiao", "Woman, Chinese"],
  ["zf_xiaoyi", "Xiao Yi", "Woman, Chinese"],
  ["zm_yunjian", "Yun Jian", "Man, Chinese"],
  ["zm_yunxi", "Yun Xi", "Man, Chinese"],
  ["zm_yunxia", "Yun Xia", "Man, Chinese"],
  ["zm_yunyang", "Yun Yang", "Man, Chinese"],
];

export default [
  // ---------------------------------------------------------------- image
  { id: 'z-image-turbo', name: 'Z-Image Turbo', variant: 'INT8', type: 'image', tier: 'start', fit: 'B', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Photorealistic images', files: [
      comfy('Comfy-Org/Z-Image-Turbo', 'split_files/diffusion_models/z_image_turbo_int8_convrot.safetensors', 'diffusion_models'),
      comfy('Comfy-Org/Z-Image-Turbo', 'split_files/text_encoders/qwen_3_4b_fp8_mixed.safetensors', 'text_encoders'),
      comfy('Comfy-Org/Z-Image-Turbo', 'split_files/vae/ae.safetensors', 'vae', 'flux1-ae.safetensors')] },
  { id: 'flux-3-klein', name: 'FLUX 3 Image Klein', variant: 'Q8', type: 'image', tier: 'default', fit: 'B', licence: 'conditional', licenceName: 'FLUX Kommunity',
    does: 'General images, editing, characters, cinematic looks', note: 'Free commercial output below a revenue limit. Read the licence before selling work made with it.', files: [
      comfy('unsloth/flux-3-image-klein-GGUF', 'flux-3-image-klein-Q8_0.gguf', 'diffusion_models'), QWEN3VL_4B, FLUX2_VAE] },
  { id: 'flux-2-klein-4b', name: 'FLUX.2 Klein 4B', variant: 'Q8', type: 'image', tier: 'default', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Commercial-safe images, inpainting, outpainting', files: [
      comfy('unsloth/FLUX.2-klein-4B-GGUF', 'flux-2-klein-4b-Q8_0.gguf', 'diffusion_models'),
      comfy('Comfy-Org/Flux-2-Klein-4B', 'split_files/text_encoders/qwen_3_4b_fp4_flux2.safetensors', 'text_encoders'), FLUX2_VAE] },
  { id: 'moss-image', name: 'MOSS-Image', variant: 'SFT INT8', type: 'image', tier: 'default', fit: 'B', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Typography and posters', note: 'Its text encoder nearly fills 8 GB. To be measured.', files: [
      comfy('Comfy-Org/MOSS-Image', 'diffusion_models/moss_image_sft_int8_convrot.safetensors', 'diffusion_models'),
      comfy('Comfy-Org/MOSS-Image', 'text_encoders/qwen3.5_9b_w4a8_gptq.safetensors', 'text_encoders'),
      comfy('Comfy-Org/MOSS-Image', 'vae/flux2-vae_small.safetensors', 'vae')] },
  { id: 'anima', name: 'Anima Aesthetic', variant: 'v1.1', type: 'image', tier: 'default', fit: 'A', licence: 'noncommercial', licenceName: 'CircleStone non-commercial',
    does: 'Anime and illustration', files: [
      comfy('circlestone-labs/Anima', 'split_files/diffusion_models/anima-aesthetic-v1.1.safetensors', 'diffusion_models'),
      comfy('circlestone-labs/Anima', 'split_files/text_encoders/qwen_3_06b_base.safetensors', 'text_encoders'),
      comfy('circlestone-labs/Anima', 'split_files/vae/qwen_image_vae.safetensors', 'vae')] },
  { id: 'qwen-image-2.1', name: 'Qwen-Image 2.1', variant: 'Q6_K', type: 'image', tier: 'optional', fit: 'B', licence: 'noncommercial', licenceName: 'Qwen Research',
    does: 'Best text in images, transparent images', files: [
      comfy('unsloth/Qwen-Image-2.1-GGUF', 'qwen-image-2.1-Q6_K.gguf', 'diffusion_models'),
      comfy('Comfy-Org/Qwen-Image-2.1', 'text_encoders/qwen3vl_8b_w4a8.safetensors', 'text_encoders'),
      comfy('Comfy-Org/Qwen-Image-2.1', 'vae/qwen_image_2.1_vae_bf16.safetensors', 'vae')] },
  { id: 'illustrious-xl', name: 'Illustrious XL', variant: 'v0.1', type: 'image', tier: 'optional', fit: 'A', licence: 'conditional', licenceName: 'Fair AI Public 1.0-SD',
    does: 'Anime with a large LoRA library', files: [
      comfy('OnomaAIResearch/Illustrious-xl-early-release-v0', 'Illustrious-XL-v0.1.safetensors', 'checkpoints')] },
  { id: 'seedvr2-3b', name: 'SeedVR2 3B', variant: 'INT8', type: 'image', tier: 'default', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Image and video upscaling, photo restoration', files: [
      comfy('Comfy-Org/SeedVR2', 'diffusion_models/seedvr2_3b_int8_convrot.safetensors', 'diffusion_models'),
      comfy('Comfy-Org/SeedVR2', 'vae/seedvr2_ema_vae_fp16.safetensors', 'vae')] },
  { id: 'seedvr2-7b', name: 'SeedVR2 7B Sharp', variant: 'INT8', type: 'image', tier: 'optional', fit: 'C', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Maximum quality upscaling', files: [
      comfy('Comfy-Org/SeedVR2', 'diffusion_models/seedvr2_7b_sharp_int8_convrot.safetensors', 'diffusion_models'),
      comfy('Comfy-Org/SeedVR2', 'vae/seedvr2_ema_vae_fp16.safetensors', 'vae')] },
  { id: 'real-esrgan', name: 'Real-ESRGAN', variant: 'x4plus', type: 'image', tier: 'default', fit: 'A', licence: 'open', licenceName: 'BSD 3-Clause',
    does: 'Instant upscaling drafts', files: [comfy('Comfy-Org/Real-ESRGAN', 'RealESRGAN_x4plus.safetensors', 'upscale_models')] },
  { id: 'codeformer', name: 'CodeFormer', variant: 'v0.1.0', type: 'image', tier: 'default', fit: 'A', licence: 'noncommercial', licenceName: 'S-Lab 1.0',
    does: 'Face restoration', files: [
      [{ github: 'sczhou/CodeFormer', tag: 'v0.1.0' }, 'codeformer.pth', 'comfy/facerestore_models/codeformer.pth']] },
  { id: 'birefnet-v2', name: 'BiRefNet v2', variant: 'DIS5K', type: 'image', tier: 'start', fit: 'A', licence: 'conditional', licenceName: 'DINOv3',
    does: 'Background removal', files: [comfy('Comfy-Org/BiRefNet-v2', 'background_removal/birefnet_v2_dis5k_bf16.safetensors', 'background_removal')] },
  { id: 'sam-3.1', name: 'SAM 3.1', variant: 'Multiplex FP16', type: 'image', tier: 'default', fit: 'A', licence: 'conditional', licenceName: 'SAM',
    does: 'Select and track objects by text or click', files: [comfy('Comfy-Org/sam3.1', 'checkpoints/sam3.1_multiplex_fp16.safetensors', 'checkpoints')] },
  { id: 'depth-anything-3', name: 'Depth Anything 3', variant: 'Mono Large', type: 'image', tier: 'default', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Depth maps', files: [comfy('Comfy-Org/Depth-Anything-3', 'geometry_estimation/depth_anything_3_mono_large.safetensors', 'geometry_estimation')] },
  { id: 'sdpose', name: 'SDPose', variant: 'Wholebody FP16', type: 'image', tier: 'optional', fit: 'A', licence: 'open', licenceName: 'MIT',
    does: 'Pose detection for pose control', files: [
      comfy('Comfy-Org/SDPose', 'checkpoints/sdpose_wholebody_fp16.safetensors', 'checkpoints'),
      comfy('Comfy-Org/SDPose', 'diffusion_models/rt_detr_v4-x-hgnet_fp16.safetensors', 'diffusion_models')] },

  // ---------------------------------------------------------------- video
  { id: 'wan-2.2-5b', name: 'Wan 2.2 TI2V 5B', variant: 'Q8', type: 'video', tier: 'start', fit: 'B', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Text to video, image to video', files: [
      comfy('QuantStack/Wan2.2-TI2V-5B-GGUF', 'Wan2.2-TI2V-5B-Q8_0.gguf', 'diffusion_models'), UMT5,
      comfy('Comfy-Org/Wan-2.2', 'split_files/vae/wan2.2_vae.safetensors', 'vae')] },
  { id: 'minimax-h3', name: 'MiniMax H3', variant: 'Pruned W4A8', type: 'video', tier: 'optional', fit: 'C', licence: 'region', licenceName: 'MiniMax H3 Community',
    does: 'Highest quality video', note: 'Licence excludes the EU, UK, South Korea and USA, outputs included.', files: [
      comfy('starsfriday/MiniMax-H3-w4a8', 'minimax_h3_fl2va_pruned_w4a8_mixed.safetensors', 'diffusion_models'), QWEN3VL_4B,
      comfy('NicoLab28/ClipProj-MiniMax-H3', 'mmh3-4b-ClipProj-v3-mlp.safetensors', 'clip_projections'),
      comfy('Comfy-Org/MiniMax-H3', 'vae/minimax_h3_video_vae_int8_convrot.safetensors', 'vae')] },
  { id: 'wan-vace', name: 'Wan 2.1 VACE 1.3B', variant: 'FP16', type: 'video', tier: 'default', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Video editing, object replacement, video to video', files: [
      comfy('Comfy-Org/Wan-2.1', 'split_files/diffusion_models/wan2.1_vace_1.3B_fp16.safetensors', 'diffusion_models'), UMT5, WAN21_VAE] },
  { id: 'wan-animate-2', name: 'Wan-Animate 2', variant: 'Turbo Q3_K_M', type: 'video', tier: 'optional', fit: 'X', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Character motion transfer', note: 'Experimental on 16 GB of RAM.', files: [
      comfy('realrebelai/Wan-Animate-2_GGUFs', 'Distilled/Wan-Animate-2-14B-TURBO-Q3_K_M.gguf', 'diffusion_models'), UMT5, WAN21_VAE,
      comfy('Comfy-Org/Wan-Animate-2', 'clip_vision/clip_vision_h.safetensors', 'clip_vision')] },
  { id: 'liveportrait', name: 'LivePortrait', variant: 'Human', type: 'video', tier: 'default', fit: 'A', licence: 'conditional', licenceName: 'MIT, with InsightFace face detector',
    does: 'Talking portraits', note: 'The bundled face detector has its own terms. Check them before commercial use.', files: hf('KwaiVGI/LivePortrait',
      'insightface/models/buffalo_l/2d106det.onnx', 'insightface/models/buffalo_l/det_10g.onnx',
      'liveportrait/base_models/appearance_feature_extractor.pth', 'liveportrait/base_models/motion_extractor.pth',
      'liveportrait/base_models/spade_generator.pth', 'liveportrait/base_models/warping_module.pth', 'liveportrait/landmark.onnx',
      'liveportrait/retargeting_models/stitching_retargeting_module.pth') },
  { id: 'latentsync', name: 'LatentSync', variant: '1.5', type: 'video', tier: 'default', fit: 'B', licence: 'conditional', licenceName: 'OpenRAIL++',
    does: 'Lip sync, quality', files: [...hf('ByteDance/LatentSync-1.5', 'latentsync_unet.pt', 'whisper/tiny.pt'), ...SD_VAE] },
  { id: 'musetalk', name: 'MuseTalk', variant: '1.5', type: 'video', tier: 'optional', fit: 'A', licence: 'open', licenceName: 'MIT',
    does: 'Lip sync, fast', files: [...hf('TMElyralab/MuseTalk', 'musetalkV15/musetalk.json', 'musetalkV15/unet.pth'), ...SD_VAE] },
  { id: 'rife', name: 'RIFE', variant: '4.26 Heavy', type: 'video', tier: 'start', fit: 'A', licence: 'open', licenceName: 'MIT and Apache 2.0',
    does: 'Smoother motion and slow motion', files: [comfy('Comfy-Org/Frame-Interpolation', 'frame_interpolation/rife_v4.26_heavy.safetensors', 'frame_interpolation')] },
  { id: 'relayvsr', name: 'RelayVSR', variant: 'x2 INT8', type: 'video', tier: 'optional', fit: 'B', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Video upscaling challenger', files: [
      comfy('Comfy-Org/RelayVSR', 'diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors', 'diffusion_models'),
      comfy('Comfy-Org/RelayVSR', 'vae/relayvsr_flash_vae_x2_fp32.safetensors', 'vae')] },

  // ---------------------------------------------------------------- audio
  { id: 'qwen3-tts-custom', name: 'Qwen3-TTS', variant: '1.7B CustomVoice', type: 'audio', tier: 'start', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Realistic speech', files: hf('Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice', ...QWEN_TTS) },
  { id: 'qwen3-tts-base', name: 'Qwen3-TTS', variant: '1.7B Base', type: 'audio', tier: 'default', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Voice cloning', files: hf('Qwen/Qwen3-TTS-12Hz-1.7B-Base', ...QWEN_TTS) },
  { id: 'qwen3-tts-design', name: 'Qwen3-TTS', variant: '1.7B VoiceDesign', type: 'audio', tier: 'default', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Design a new voice from a description', files: hf('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', ...QWEN_TTS) },
  { id: 'chatterbox-turbo', name: 'Chatterbox Turbo', variant: '350M', type: 'audio', tier: 'default', fit: 'A', licence: 'open', licenceName: 'MIT',
    does: 'Expressive speech', files: hf('ResembleAI/chatterbox-turbo', 'added_tokens.json', 'conds.pt', 'merges.txt', 's3gen_meanflow.safetensors',
      'special_tokens_map.json', 't3_turbo_v1.safetensors', 't3_turbo_v1.yaml', 'tokenizer_config.json', 've.safetensors', 'vocab.json') },
  { id: 'kokoro', name: 'Kokoro', variant: '82M', type: 'audio', tier: 'default', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Instant speech for previews', files: hf('hexgrad/Kokoro-82M', 'config.json', 'kokoro-v1_0.pth', 'voices/af_heart.pt', 'voices/am_michael.pt', 'voices/bf_emma.pt', 'voices/hf_alpha.pt', 'voices/hm_omega.pt') },
  // Kokoro's other voices: each is its own small download, chosen in the voice setting. Hidden from the model list.
  ...VOICES.map(([v, label, does]) => ({ id: `kokoro-voice-${v}`, name: 'Kokoro voice', variant: label, type: 'audio', tier: 'optional', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: `${does}. A voice for Kokoro.`, hidden: true, files: hf('hexgrad/Kokoro-82M', `voices/${v}.pt`) })),
  { id: 'nemotron-streaming', name: 'Nemotron 3.5 ASR Streaming', variant: '0.6B Q8', type: 'audio', tier: 'start', fit: 'A', licence: 'open', licenceName: 'OpenMDW 1.1',
    does: 'Live dictation, English and Hindi included', files: [
      ...hf('handy-computer/nemotron-3.5-asr-streaming-0.6b-gguf', 'nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf'),
      ...hf('handy-computer/silero-vad-v6.2-gguf', 'silero-vad-v6.2-F32.gguf')] },
  { id: 'herald-cleanup', name: 'Herald Cleanup', variant: '1.7B Q8', type: 'audio', tier: 'start', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Tidies dictated English', files: hf('herald-dictation/herald-cleanup-1.7B-GGUF', 'herald-cleanup-1.7B-Q8_0.gguf') },
  { id: 'whisper-large-v3', name: 'Whisper Large V3', variant: 'CTranslate2', type: 'audio', tier: 'start', fit: 'A', licence: 'open', licenceName: 'MIT',
    does: 'Transcription and subtitles', files: hf('Systran/faster-whisper-large-v3', 'config.json', 'model.bin', 'preprocessor_config.json', 'tokenizer.json', 'vocabulary.json') },
  { id: 'pyannote', name: 'pyannote Community-1', variant: '1.0', type: 'audio', tier: 'optional', fit: 'A', licence: 'open', licenceName: 'CC BY 4.0',
    does: 'Speaker labels', files: hf('pyannote/speaker-diarization-community-1', 'config.yaml', 'embedding/pytorch_model.bin', 'plda/plda.npz', 'plda/xvec_transform.npz', 'segmentation/pytorch_model.bin') },
  { id: 'ace-step-1.5', name: 'ACE-Step 1.5', variant: '2B SFT + 1.7B LM', type: 'audio', tier: 'default', fit: 'B', licence: 'open', licenceName: 'MIT',
    does: 'Songs, instrumentals, scores', files: [
      ['ACE-Music/acestep-v15-sft', 'model.safetensors', 'comfy/diffusion_models/acestep_v1.5_sft.safetensors'],
      comfy('Comfy-Org/ACE-Step-1.5', 'split_files/text_encoders/qwen_1.7b_ace15.safetensors', 'text_encoders'),
      comfy('Comfy-Org/ACE-Step-1.5', 'split_files/text_encoders/qwen_0.6b_ace15.safetensors', 'text_encoders'),
      comfy('Comfy-Org/ACE-Step-1.5', 'split_files/vae/ace_1.5_vae.safetensors', 'vae')] },
  { id: 'ace-music-v1', name: 'ACE Music v1 Flash', variant: 'INT8', type: 'audio', tier: 'optional', fit: 'B', licence: 'conditional', licenceName: 'ACE Music Community',
    does: 'Songs, quality challenger', files: [comfy('Comfy-Org/ACE-Music-V1-Flash', 'checkpoints/ace_music_v1_flash_int8_convrot.safetensors', 'checkpoints')] },
  { id: 'minimax-music-3', name: 'MiniMax Music 3', variant: 'INT8', type: 'audio', tier: 'optional', fit: 'C', licence: 'conditional', licenceName: 'MiniMax-Music3 Community',
    does: 'Songs, maximum quality, slow', files: [
      comfy('Comfy-Org/MiniMax-Music-3', 'diffusion_models/minimax_music3_dit_int8_convrot.safetensors', 'diffusion_models'),
      comfy('Comfy-Org/MiniMax-Music-3', 'text_encoders/minimax_music3_text_encoder_pruned_int8_convrot.safetensors', 'text_encoders'),
      comfy('Comfy-Org/MiniMax-Music-3', 'vae/minimax_music3_dav.safetensors', 'vae')] },
  { id: 'stable-audio-3-sfx', name: 'Stable Audio 3', variant: 'Small SFX', type: 'audio', tier: 'start', fit: 'A', licence: 'conditional', licenceName: 'Stability Community',
    does: 'Sound effects', files: [
      comfy('Comfy-Org/stable-audio-3', 'checkpoints/stable_audio_3_small_sfx.safetensors', 'checkpoints'),
      comfy('Comfy-Org/stable-audio-3', 'text_encoders/t5gemma_b_b_ul2.safetensors', 'text_encoders')] },
  { id: 'stable-audio-3-medium', name: 'Stable Audio 3', variant: 'Medium Q8', type: 'audio', tier: 'default', fit: 'A', licence: 'conditional', licenceName: 'Stability Community',
    does: 'Ambience and textures', files: [
      ...hf('thepatch/stable-audio-3-medium-GGUF', 'stable-audio-3-medium-dit-1.5B-v1.0-Q8_0.gguf', 'stable-audio-3-medium-same-l-v1.0-Q8_0.gguf'),
      comfy('Comfy-Org/stable-audio-3', 'text_encoders/t5gemma_b_b_ul2.safetensors', 'text_encoders')] },
  { id: 'mmaudio', name: 'MMAudio', variant: 'Large 44.1 kHz v2', type: 'audio', tier: 'default', fit: 'B', licence: 'noncommercial', licenceName: 'CC BY-NC 4.0 weights',
    does: 'Sound that matches a video', files: [
      comfy('Kijai/MMAudio_safetensors', 'mmaudio_large_44k_v2_fp16.safetensors', 'mmaudio'),
      comfy('Kijai/MMAudio_safetensors', 'apple_DFN5B-CLIP-ViT-H-14-384_fp16.safetensors', 'mmaudio'),
      comfy('Kijai/MMAudio_safetensors', 'mmaudio_vae_44k_fp16.safetensors', 'mmaudio'), SYNCHFORMER,
      ['nvidia/bigvgan_v2_44khz_128band_512x', 'config.json', 'comfy/mmaudio/nvidia/bigvgan_v2_44khz_128band_512x/config.json'],
      ['nvidia/bigvgan_v2_44khz_128band_512x', 'bigvgan_generator.pt', 'comfy/mmaudio/nvidia/bigvgan_v2_44khz_128band_512x/bigvgan_generator.pt']] },
  { id: 'rvc', name: 'RVC', variant: 'V2 base', type: 'audio', tier: 'default', fit: 'A', licence: 'open', licenceName: 'MIT',
    does: 'Voice conversion with a trained voice', files: hf('lj1995/VoiceConversionWebUI', 'hubert_base.pt', 'rmvpe.pt', 'pretrained_v2/f0G40k.pth', 'pretrained_v2/f0D40k.pth') },
  { id: 'seed-vc', name: 'Seed-VC', variant: 'Small + singing', type: 'audio', tier: 'optional', fit: 'A', licence: 'conditional', licenceName: 'GPL-3.0',
    does: 'Voice conversion without training', files: hf('Plachta/Seed-VC', 'DiT_seed_v2_uvit_whisper_small_wavenet_bigvgan_pruned.pth', 'config_dit_mel_seed_uvit_whisper_small_wavenet.yml', 'DiT_seed_v2_uvit_whisper_base_f0_44k_bigvgan_pruned_ft_ema_v2.pth') },
  { id: 'bs-roformer', name: 'BS-RoFormer', variant: 'FT1 12.55', type: 'audio', tier: 'default', fit: 'A', licence: 'conditional', licenceName: 'GPL-3.0',
    does: 'Split vocals and instruments', files: hf('anvuew/BS-RoFormer', 'bs_roformer_ft1_anvuew_sdr_12.55.ckpt', 'config.yaml') },
  { id: 'sam-audio', name: 'SAM-Audio', variant: 'Base Q8', type: 'audio', tier: 'optional', fit: 'A', licence: 'conditional', licenceName: 'SAM',
    does: 'Isolate any sound you describe', files: hf('audio-cpp/SAM-Audio-GGUF', 'sam-audio-base-q8_0.gguf') },
  { id: 'deepfilternet', name: 'DeepFilterNet', variant: '3 ONNX', type: 'audio', tier: 'default', fit: 'CPU', licence: 'open', licenceName: 'MIT',
    does: 'Background noise removal', files: hf('soniqo/DeepFilterNet3-ONNX', 'config.json', 'deepfilter-auxiliary.bin', 'deepfilter.onnx') },
  { id: 'resemble-enhance', name: 'Resemble Enhance', variant: 'Stage 2', type: 'audio', tier: 'default', fit: 'A', licence: 'open', licenceName: 'MIT',
    does: 'Speech enhancement', files: hf('ResembleAI/resemble-enhance', 'enhancer_stage2/ds/G/default/mp_rank_00_model_states.pt', 'enhancer_stage2/ds/G/latest', 'enhancer_stage2/hparams.yaml') },
  { id: 'dots-tts', name: 'dots.tts soar', variant: '2B', type: 'audio', tier: 'optional', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Voice cloning challenger', files: hf('dots-studio/dots.tts-soar', 'added_tokens.json', 'chat_template.jinja', 'config.json', 'latent_stats.pt', 'llm_config.json', 'merges.txt',
      'model.safetensors', 'speaker_encoder.safetensors', 'special_tokens_map.json', 'tokenizer.json', 'tokenizer_config.json', 'vocab.json', 'vocoder.safetensors') },
  { id: 'voxcpm2', name: 'VoxCPM2', variant: '2B', type: 'audio', tier: 'optional', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Voice cloning challenger', files: hf('openbmb/VoxCPM2', 'audiovae.pth', 'config.json', 'model.safetensors', 'special_tokens_map.json', 'tokenization_voxcpm2.py', 'tokenizer.json', 'tokenizer_config.json') },

  // ---------------------------------------------------------------- 3d
  { id: 'trellis-2', name: 'TRELLIS.2', variant: 'INT8', type: '3d', tier: 'start', fit: 'B', licence: 'open', licenceName: 'MIT, DINOv3 encoder',
    does: 'Image to 3D with PBR materials', note: 'Its authors ask for 24 GB. This smaller build is to be measured here.', files: [
      comfy('Comfy-Org/TRELLIS.2', 'diffusion_models/trellis_2_int8_convrot.safetensors', 'diffusion_models'), SHAPE_VAE, TEX_VAE, DINO_L_NAF] },
  { id: 'direct3d-v3', name: 'Direct3D v3', variant: '1.1 1536 INT8', type: '3d', tier: 'start', fit: 'A', licence: 'open', licenceName: 'MIT, DINOv3 encoder',
    does: 'Adds fine detail to a 3D shape', files: [
      comfy('Comfy-Org/Direct3D-v3', 'diffusion_models/direct3d_v3_1.1_1536_int8_convrot.safetensors', 'diffusion_models'), DINO_H] },
  { id: 'hunyuan3d-mini', name: 'Hunyuan3D 2.0 Mini', variant: 'FP16', type: '3d', tier: 'optional', fit: 'A', licence: 'region', licenceName: 'Tencent Hunyuan Community',
    does: 'Image to 3D shape, dependable fallback', note: 'Licence excludes the EU, UK and South Korea.', files: hf('tencent/Hunyuan3D-2mini',
      'hunyuan3d-dit-v2-mini/config.yaml', 'hunyuan3d-dit-v2-mini/model.fp16.safetensors', 'hunyuan3d-vae-v2-mini/config.yaml', 'hunyuan3d-vae-v2-mini/model.fp16.safetensors') },
  { id: 'pixal3d', name: 'Pixal3D', variant: 'INT8', type: '3d', tier: 'optional', fit: 'B', licence: 'open', licenceName: 'MIT, DINOv3 encoder',
    does: 'Image to 3D alternative', files: [
      comfy('Comfy-Org/Pixal3D', 'diffusion_models/pixal3d_int8_convrot.safetensors', 'diffusion_models'), SHAPE_VAE, TEX_VAE, DINO_L_NAF] },
  { id: 'pixal3d-multiview', name: 'Pixal3D Multi-view', variant: 'INT8', type: '3d', tier: 'default', fit: 'B', licence: 'open', licenceName: 'MIT, DINOv3 encoder',
    does: '3D from several photos', files: [
      comfy('Comfy-Org/Pixal3D', 'diffusion_models/pixal3d_multiview_int8_convrot.safetensors', 'diffusion_models'), SHAPE_VAE, TEX_VAE, DINO_L_NAF] },
  { id: 'stable-fast-3d', name: 'Stable Fast 3D', variant: '1.0', type: '3d', tier: 'optional', fit: 'A', licence: 'conditional', licenceName: 'Stability Community',
    does: 'Quick textured 3D drafts', files: hf('stabilityai/stable-fast-3d', 'config.yaml', 'model.safetensors') },
  { id: 'ultratex', name: 'UltraTex', variant: 'Klein 9B INT8', type: '3d', tier: 'optional', fit: 'C', licence: 'noncommercial', licenceName: 'FLUX Non-Commercial',
    does: 'Texture an existing 3D model', files: [
      comfy('Comfy-Org/UltraTex', 'diffusion_models/flux-2-klein-base-9b_int8_convrot.safetensors', 'diffusion_models'),
      comfy('Comfy-Org/UltraTex', 'embeddings/flux-2-klein-9b_empty_prompt.safetensors', 'embeddings'),
      comfy('Comfy-Org/UltraTex', 'loras/flux-2-klein-9b_distill_lora_avg_rank_345_bf16.safetensors', 'loras'),
      comfy('Comfy-Org/UltraTex', 'loras/ultratex_flux2_klein_9b_albedo_lora_bf16.safetensors', 'loras'),
      comfy('Comfy-Org/UltraTex', 'loras/ultratex_flux2_klein_9b_metallic_roughness_lora_bf16.safetensors', 'loras'),
      comfy('Comfy-Org/UltraTex', 'vae/ultratex_flux2_vae_fp32.safetensors', 'vae'), FLUX2_VAE] },
  { id: 'unirig', name: 'UniRig', variant: 'Articulation-XL', type: '3d', tier: 'default', fit: 'B', licence: 'open', licenceName: 'MIT',
    does: 'Automatic character rigging', files: hf('VAST-AI/UniRig', 'skeleton/articulation-xl_quantization_256/model.ckpt', 'skin/articulation-xl/model.ckpt') },
  { id: 'kimodo', name: 'Kimodo', variant: 'SOMA RP 1.2', type: '3d', tier: 'optional', fit: 'B', licence: 'conditional', licenceName: 'NVIDIA Open Model',
    does: 'Human motion from text', note: 'Also needs a separate text encoder, chosen when its engine is set up.', files: hf('nvidia/Kimodo-SOMA-RP-v1.2', 'config.yaml', 'model.safetensors',
      'stats/motion/body/mean.npy', 'stats/motion/body/std.npy', 'stats/motion/global_root/mean.npy', 'stats/motion/global_root/std.npy', 'stats/motion/local_root/mean.npy', 'stats/motion/local_root/std.npy') },
  { id: 'moge-2', name: 'MoGe 2', variant: 'ViT-L Normal', type: '3d', tier: 'default', fit: 'A', licence: 'conditional', licenceName: 'MIT or CC BY-NC-SA, sources differ',
    does: 'Depth, surface normals and camera', note: 'Treat as non-commercial until the licence is confirmed.', files: [comfy('Comfy-Org/MoGe', 'geometry_estimation/moge_2_vitl_normal_fp16.safetensors', 'geometry_estimation')] },
  { id: 'idol', name: 'Idol', variant: 'FP16', type: '3d', tier: 'optional', fit: 'A', licence: 'open', licenceName: 'Apache 2.0, DINOv3 encoder',
    does: 'Gaussian splat from one image', files: [
      comfy('Comfy-Org/Idol', 'diffusion_models/idol_fp16.safetensors', 'diffusion_models'),
      comfy('Comfy-Org/Idol', 'vae/idol_decoder_fp16.safetensors', 'vae'), DINO_H, FLUX2_VAE] },

  // ---------------------------------------------------------------- language
  { id: 'qwen3.5-2b', name: 'Qwen3.5 2B', variant: 'Q4_K_M', type: 'language', tier: 'default', fit: 'CPU', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Understands what you ask for when Auto is not sure, on the processor', files: hf('unsloth/Qwen3.5-2B-GGUF', 'Qwen3.5-2B-Q4_K_M.gguf') },
  { id: 'qwen3.5-4b', name: 'Qwen3.5 4B', variant: 'Q4_K_M', type: 'language', tier: 'start', fit: 'CPU', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Always-on helper: routing, prompts, clean-up', files: hf('unsloth/Qwen3.5-4B-GGUF', 'Qwen3.5-4B-Q4_K_M.gguf', 'mmproj-F16.gguf') },
  { id: 'qwen3.5-9b', name: 'Qwen3.5 9B', variant: 'Q4_K_M', type: 'language', tier: 'default', fit: 'A', licence: 'open', licenceName: 'Apache 2.0',
    does: 'Prompt writing, captions, image questions, OCR', files: hf('unsloth/Qwen3.5-9B-GGUF', 'Qwen3.5-9B-Q4_K_M.gguf', 'mmproj-F16.gguf') },
  { id: 'bge-m3', name: 'BGE-M3', variant: 'PyTorch', type: 'language', tier: 'default', fit: 'CPU', licence: 'open', licenceName: 'MIT',
    does: 'Search your library by meaning', files: hf('BAAI/bge-m3', '1_Pooling/config.json', 'config.json', 'config_sentence_transformers.json', 'modules.json', 'pytorch_model.bin',
      'sentence_bert_config.json', 'sentencepiece.bpe.model', 'special_tokens_map.json', 'tokenizer.json', 'tokenizer_config.json') },
];
