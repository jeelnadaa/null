# Connect your graphics card

null works out most of this by itself. Open **Settings → This PC** to see what it found, what is missing and how to fix it. This page explains the same things in more detail.

## What you need

| | Works well | Works with limits | Not used |
|---|---|---|---|
| **Windows** | NVIDIA with 8 GB or more | NVIDIA with 6 GB | AMD and Intel graphics |
| **Linux** | NVIDIA with 8 GB or more | NVIDIA with 6 GB, recent AMD with ROCm | Intel graphics |
| **macOS** | Apple silicon with 24 GB or more | Apple silicon with 16 GB | Macs with Intel chips |

You also want 16 GB of memory (32 GB is better) and about 60 GB of free space on a fast drive.

null is developed and measured on an RTX 3070 Ti Laptop with 8 GB under Windows. The other systems are built and tested automatically, but have not been measured with real jobs yet.

**No suitable card?** Speech, dictation and small language models still run on the processor. Pictures would take many minutes, and video and 3D are not practical.

## Windows with an NVIDIA card

1. Get the newest driver from [nvidia.com/drivers](https://www.nvidia.com/drivers) or with the NVIDIA app. Version **580 or newer** is needed. You do not need to install CUDA: null brings its own copy.
2. Restart the computer.
3. Open null, go to **Settings → This PC** and choose **Check again**.

To check outside null, open a terminal and run:

```powershell
nvidia-smi
```

It should show your card and the driver version.

### Make the page file larger (16 GB of memory)

Large models are read through memory. With 16 GB, Windows needs room to spill over.

1. Open Start and search for **View advanced system settings**.
2. Choose **Performance → Settings → Advanced → Virtual memory → Change**.
3. Turn off automatic management, pick your fastest drive, choose **Custom size**, and enter **32768** for both sizes.
4. Choose **Set**, then **OK**, and restart.

## Laptops

- **Plug in the charger.** On battery, the card gets a fraction of its power.
- **Choose the performance mode** in the maker's app (NitroSense, Armoury Crate, Vantage, Omen Hub and so on).
- **Hybrid graphics is fine, and better.** The window is drawn by the small graphics chip, so the NVIDIA card keeps all its memory for models. If the card is missing from the list, check that the mode is not "integrated only" or "eco".
- **Give it air.** At about 87 °C most laptop cards slow themselves down, and jobs then take up to twice as long. Raising the back of the laptop helps. null tells you when this happens.

## External cards (Thunderbolt or OCuLink)

1. Connect and switch on the card **before** you start the computer.
2. Approve the device if Windows or Linux asks.
3. Install the NVIDIA driver with the card connected, and restart.
4. Connect a monitor to the computer, not to the card, so the card keeps its memory for models.

## Linux

**NVIDIA:** install the maker's driver, version 580 or newer, from your distribution.

```sh
sudo ubuntu-drivers install   # Ubuntu
nvidia-smi                    # should show your card
```

**AMD:** install ROCm for your card, add yourself to its groups, and sign in again. Support depends on the card: see [AMD's list](https://rocm.docs.amd.com).

```sh
sudo usermod -aG render,video $USER
```

## macOS

There is nothing to install. The graphics cores use the same memory as everything else, so a Mac with more memory runs larger models.

## When something does not work

| What you see | What helps |
|---|---|
| "Your NVIDIA card is not answering" | Install the driver again and restart. On a laptop, leave the "eco" graphics mode. |
| "Ran out of memory" | Choose **Draft**, or close games and browsers. Steam and browsers often hold several hundred MB. |
| "The engine cannot see the graphics card" | The driver is too old. Update it, restart, and choose **Try again** on the engine in **Models**. |
| Jobs are slow | Look for heat and power in **Settings → This PC**, and check that the charger is connected. |
| An engine does not start | The reason is in the logs folder: **Settings → This PC → Open the logs**. |

Still stuck? [Open an issue](https://github.com/jeelnadaa/null/issues) with the text from **Settings → This PC** and the end of `logs/null.log`. The log does not contain your prompts.
