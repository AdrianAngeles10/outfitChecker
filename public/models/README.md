# garments-v1.onnx

Finds tops, bottoms and full-length pieces in a photo. Runs in the browser.

- Source: https://github.com/levindabhi/cloth-segmentation (MIT, Copyright (c) 2021 Levin Dabhi)
- Architecture: U2-Net, https://github.com/xuebinqin/U-2-Net (Apache-2.0)
- Changed here: weights stored as 8-bit to cut the download from 176 MB to 44 MB
- Input: 1x3x768x768 RGB, scaled to -1..1. Output: 1x4x768x768 scores for
  background, top, bottom, full-length.
