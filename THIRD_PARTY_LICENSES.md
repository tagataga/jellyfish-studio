# 第三方资源与发布核对

## University of Iowa Musical Instrument Samples（Iowa MIS）

University of Iowa Electronic Music Studios / Lawrence Fritts. The [official use statement](https://theremin.music.uiowa.edu/MIS.html) permits use of the recordings in projects without restrictions. The [Steinway B piano inventory](https://theremin.music.uiowa.edu/MISpiano.html) lists the source AIFF recordings.

The [v3 manifest](web/assets/samples/v3-iowa-clean/manifest.json) records the original AIFF URLs, input and output SHA-256 hashes, pitch substitutions and sizes for 146 stereo 44.1 kHz MP3s. Jellyfish Studio remastered the 28 pp notes from the verified Iowa AIFFs using stereo spectral noise reduction. The 88 mf and 30 ff files retain their approved 8086 bytes. E♭1 pp and A1 pp retain their respective +6 dB and +8 dB playback gains.

To reproduce the bank, cache the listed pp AIFFs in `.cache/iowa-mis/` and run `python scripts/build_clean_piano.py` with NumPy, SciPy, SoundFile and FFmpeg with libmp3lame. The builder reads the reference bank from Git commit `378651f`. Run `python scripts/check_samples.py` to check the encoded output.

## ASAP Dataset 示范 MIDI

[ASAP Dataset](https://github.com/fosfrancesco/asap-dataset)，Francesco Foscarin、Andrew McLeod、Philippe Rigaux、Florent Jacquemard、Masahiko Sakai；[数据集论文](https://doi.org/10.5281/zenodo.4245490)。[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)；示范曲非商业使用，MIDI 内容未改、仅重命名。逐文件来源及校验值在 `scripts/fetch_demo_midis.py`，网页输出已经包含 `web/assets/demos/ATTRIBUTION.txt`。项目代码的 MITNC-1.0 许可不改变示范文件的原许可。

## PDF.js

Mozilla Foundation，PDF.js 3.11.174，Apache-2.0；见[上游许可](https://github.com/mozilla/pdf.js/blob/v3.11.174/LICENSE)及 `web/vendor/pdfjs/` 内文件头。发布副本保留版权头、上游许可证全文和适用告知。仓库内嵌版本未在 T11 升级：按 [Mozilla 公告](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq)，应用构造 PDF 文档时禁用可选求值。这个设置不是对旧依赖的全面安全保证；公开部署前应复核并规划升级到受支持版本。

## Jellyfish Studio

项目代码：[MITNC-1.0](LICENSE)。不包含用户自行导入的本地 PDF 或 MIDI 的权利。
