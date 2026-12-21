# 打包字体

## 落地页与登录

`css/fonts/landing-sans.woff2` 是 [Adobe 思源黑体 CN 2.005](https://github.com/adobe-fonts/source-han-sans/tree/a4f7cf94edfb9d7ffbdfc4841de276358bd7e0f2) 的可变字体子集，内部名称为 Harta Landing Sans。文件内嵌 [SIL OFL 1.1 许可](landing-sans-OFL.txt)，随客户端静态资源发布。

落地页、演示或登录文案增加汉字时，在仓库根目录重新生成并提交 WOFF2 文件。运行应用无需安装字体工具。

```sh
font=$(mktemp)
curl -fsSL https://raw.githubusercontent.com/adobe-fonts/source-han-sans/a4f7cf94edfb9d7ffbdfc4841de276358bd7e0f2/Variable/TTF/Subset/SourceHanSansCN-VF.ttf -o "$font" &&
  uv run --no-project --with fonttools==4.69.1 --with brotli==1.2.1 python fonts/subset-landing.py "$font"
rm -f "$font"
```

## PDF 导出

`wqy-microhei.ttc`（文泉驿微米黑）随仓库分发，作为 PDF 导出的首选中文字体，
这样任何机器（包括没有装系统字体的 Ubuntu 服务器）clone 后即可导出，
无需 `apt install fonts-noto-cjk` 之类的系统操作。

- 来源：Ubuntu `fonts-wqy-microhei_0.2.0-beta-3.1_all.deb`
  （上游 https://sourceforge.net/projects/wqy/files/wqy-microhei/ ）
- 许可：Apache-2.0 或 GPL-3+（含字体嵌入例外），详见 `wqy-microhei-copyright`。
- 代码引用：`lib/report-export.mjs` 的 `CJK_FONT_CANDIDATES`，
  可用环境变量 `HARTA_CJK_FONT` 覆盖为本机任意 TTF/TTC。
