# 第三方资源与发布核对

## University of Iowa Musical Instrument Samples（Iowa MIS）

University of Iowa Electronic Music Studios / Lawrence Fritts。官方 [使用说明](https://theremin.music.uiowa.edu/MIS.html) 允许在项目中使用其录音。公开包使用版本化的 `web/assets/samples/v1/`；构建入口 `scripts/build_steinway_samples.py` 指向 Iowa 原始 AIFF，转换、分层响度调整，必要时用邻近的同层采样移调。不要把另一个本地试听包或第三方转存站的 MP3 当作相同来源包。在远程发布前，对实际上传的三层文件及清单重新核对来源，并保留已试听版本之间的区别。

## ASAP Dataset 示范 MIDI

[ASAP Dataset](https://github.com/fosfrancesco/asap-dataset)，Francesco Foscarin、Andrew McLeod、Philippe Rigaux、Florent Jacquemard、Masahiko Sakai；[数据集论文](https://doi.org/10.5281/zenodo.4245490)。[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)；示范曲非商业使用，MIDI 内容未改、仅重命名。逐文件来源及校验值在 `scripts/fetch_demo_midis.py`，网页输出已经包含 `web/assets/demos/ATTRIBUTION.txt`。项目代码的 MIT 许可不改变示范文件的原许可。

## PDF.js

Mozilla Foundation，PDF.js 3.11.174，Apache-2.0；见[上游许可](https://github.com/mozilla/pdf.js/blob/v3.11.174/LICENSE)及 `web/vendor/pdfjs/` 内文件头。发布副本保留版权头、上游许可证全文和适用告知。仓库内嵌版本未在 T11 升级：按 [Mozilla 公告](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq)，应用构造 PDF 文档时禁用可选求值。这个设置不是对旧依赖的全面安全保证；公开部署前应复核并规划升级到受支持版本。

## Jellyfish Studio

项目代码：[MIT](LICENSE)。不包含用户自行导入的本地 PDF 或 MIDI 的权利。
