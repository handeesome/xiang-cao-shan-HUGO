# 香草山 V2 设计系统

[开发评审页](http://localhost:1399/design-system/) · [截图](comparison.md) · [总览](README.md)

## 原则与实现

参考 [Base UI 首页](https://base-ui.com/)、[Quick start](https://base-ui.com/react/overview/quick-start) 与 [Styling](https://base-ui.com/react/handbook/styling)。书架沿用无预设样式的 Button、Input 与 React portal。其余交互优先保留原生链接、select、details、range、video 和已有 Hugo partial。选择状态由真实的 aria-pressed、aria-expanded、aria-current 或 data 属性驱动，焦点用 :focus-visible 表达。

[语义变量](../../assets/tokens.css) 与 [站点样式](../../assets/site.css) 在 [site-head](../../layouts/partials/site-head.html) 合并、压缩并指纹化。主题样式负责阅读、设置、播放器和最近更新。诗歌页单独加载 [music.css](../../assets/music.css)。未添加运行时依赖或整套中文字体。

## 色彩与层次

暖中性纸底延续插图和书封的温度。松绿用于行动、位置与文字链接。大面积保持低对比材料差异，把较强对比留给文字和可操作边界。夜间背景使用同一色相的深色，强调色转为浅绿。米色模式保留偏棕文字，减弱跟读底色的绿色。

| 用途 | 变量 |
| --- | --- |
| 纸面、弹层、选区底色 | --surface、--panel、--soft |
| 主要、次要、辅助文字 | --ink、--secondary、--muted |
| 细分隔、控件边线、输入边线 | --line-subtle、--line、--line-strong |
| 操作与反白文字 | --accent、--on-accent |
| 焦点、文字选择、跟读 | --focus、--selection、--reading-highlight |
| 状态语义 | --success、--warning、--danger。错误附带文字和重试操作 |

## 字、间距与组件

- 界面使用 --sans。中文回退覆盖苹方、微软雅黑与 Noto Sans CJK。书名层级和章标题使用 --serif，优先宋体与 Noto Serif CJK。正文保留用户的可用字体和字号偏好。
- 辅助数字 13px、次级说明 14px、常规界面 15–16px。正文默认手机 17px、桌面 18px，行高 1.92，段距 1em。标题平衡换行，时间读数使用等宽数字。桌面阅读栏上限 --measure 为 38em，调大字号后每行字数相应减少。
- --space-* 使用 4、8、12、16、20、24、32、40px。圆角分为书封细节 4px、控件 8px 和面板 12px。阴影只用于有物理层次的书封、浮层等。强调播放键保留圆形。
- --target 为 44px。多数操作以此作为最小高度，极窄顶栏通过缩短横向宽度容纳品牌与三个栏目。键盘可用 / 搜索，Enter 移到首个结果，Esc 清空或关闭当前面板。关闭菜单后恢复焦点。减少动态效果时关闭装饰动画与平滑滚动。
- 点击书架书名可回到记录位置。目录的上次读到只作标记，不强制改变读者选中的章节。音频的精简与展开保留同一进度。收起只隐藏面板，暂停由播放键控制。

## 响应式布局

常用阈值在媒体查询中保留为静态值，避免在媒体查询中引用无法解析的自定义属性。Sass 中阅读侧栏切换点为 $mobile-breakpoint。

| 宽度 | 布局 |
| --- | --- |
| 1024px 以上 | 主容器最大 1160px，书架六列，章节侧栏与正文并排 |
| 801–1024px | 四列，阅读工具切换至移动顶栏 |
| 621–800px | 三列，搜索占独立行，儿童目录改为一列 |
| 620px 及以下 | 书架两列，筛选占整行。600px 及以下播放器贴底，560px 及以下诗歌使用横向条目 |
| 375px 及以下 | 简化筛选图标，保留文字和下拉提示 |

## 开发评审

[模板](../../layouts/partials/design-showroom.html) 只由 development 环境的首页发布为独立静态资源，不进入内容树。页面有 noindex、nofollow，正常导航无入口。顶部使用真正的导航、搜索、主题和书架。内容窗口加载实际章节、播放器、儿童与诗歌页。这里只展示站点已用组件。操作与同端口站点共享本地偏好，建议用独立浏览器配置评审。生产构建应使用干净输出目录，避免保留旧开发文件。
