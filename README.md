# dsh-session-beautify

**会话与工作区美化插件** — 给 DeepSeek Harness (DSH) 侧边栏的会话行和工作区行加自定义外观。

给每个会话的标题、每个工作区的名称单独设置**颜色 / 文字发光 / 字体粗细 / 字体阴影**。样式保存在本机浏览器里，刷新不丢。

Sets the colour, text glow, font weight and text shadow of each session title and
each workspace name in the sidebar. Every row keeps its own style, stored in the
browser and applied again after each reload.

---

## 它做什么

- 右键任意会话行 → 菜单里多一项 **「自定义外观」**
- 右键任意工作区行（侧栏里的项目目录）→ 同一个菜单项、同一个弹窗
- 弹窗里选颜色（预设色板 / 取色器 / RGB 三通道）、拖发光强度、选字重、开阴影、斜体/下划线/删除线、等宽、字间距、透明度、底色胶囊、徽标，底部有实时预览
- 点「完成」立刻生效；「清除自定义」一键还原
- 样式**按会话、按工作区分别保存**，互不影响（按 id 存，工作区改名不丢色）
- **规则**：按标题（子串或正则）、工作目录、工作区路径、会话状态（运行中/空闲/已完成/子代理）自动上色；优先级小的规则先赢，行自己的样式永远压过规则
- **预设**：14 个内置预设（一键经典蓝/沉稳绿/加粗/斜体/胶囊底色…），可另存自己的预设
- **主题包**：在宿主的调色板之上叠一层 `--dsw-alias-*` 令牌（明暗两套），可随时撤掉恢复原样
- **行装饰**：标题后的徽标、标题前的颜色圆点、行尾的快捷按钮、悬停卡片里的摘要
- **设置页**：设置面板里多一栏「会话外观」，含概览 / 预设 / 规则 / 主题包 / 数据五个页签，带撤销重做
- **导入导出**：整份配置就是一个 JSON，可以复制到剪贴板或导出后再导入回来
- 样式表持久化在浏览器 `localStorage`（键 `dsh.sessionBeautify.styling.v1`），刷新、重启 DSH 都在
- v0.2.x 的旧配置**原样读入**，不需要迁移步骤

## 怎么做到的

DSH 侧边栏的行是**宿主自己画的**。这个插件不替换侧栏、不重画树，只做几件事：

1. 在宿主的会话菜单座位（`sidebar.workspaces.session.menu.item`）注册「自定义外观」
2. 在宿主的共享右键菜单能力（`contextMenus`，target `workspace`）注册工作区菜单项
3. 弹窗挂在 `shell.overlay` 座位（不能挂在菜单行里 —— 菜单行会随菜单卸载）
4. 把样式写进**宿主行元素**的 inline style
5. 行装饰画进宿主给的行内座位（`sidebar.session.row.leading` / `.trailing` / `.hover`、`sidebar.workspaces.session.row.action`）
6. 设置页注册在 `settings.section` 座位（order 78）
7. 主题包通过宿主的 `theme` 服务叠一层令牌（`theme.overrideTokens`）

第 4 步靠宿主给每行留的稳定句柄。两种行的结构不一样，标题位置也不同：

```
div.sessionRow[data-row-key="session:<id>"]        div.projectRow[data-row-key="workspace:<workspaceId>"]
  ├─ [0] 状态灯                                       ├─ [0] 文件夹图标
  ├─ [1] 标题      ← 会话样式写这里                    ├─ [1] 展开箭头
  ├─ [2] 时间                                         ├─ [2] 名称容器 > [0] 名称  ← 工作区样式写这里
  ├─ [3] 置顶标记                                     └─ [3] 操作区
  └─ [4] 操作区
```

只写标题 / 名称，不写整行 —— 这样时间戳、状态灯、文件夹图标保留自己的颜色，不会被染色。

宿主重绘侧栏时会替换行元素、丢掉 inline style，所以插件挂了一个 `MutationObserver`，
只在**会话行或工作区行进入 DOM** 时补涂，没自定义过任何行时完全不做事。

工作区菜单项在 `order: 250`，排在「重命名」(100)、「在应用中打开」(200) 之后、「删除」(300) 之前。
`contextMenus` 是**嵌套注入**的独立依赖：宿主没有这个服务时，只丢工作区菜单项，会话上色照常工作。

## 安装

### 方式一：从 GitHub 安装（推荐）

```bash
dsh plugin --profile <profile> add github:chuilian/dsh-session-beautify
```

也可以在 Web GUI 的插件管理器里填同一个来源。安装完成后刷新页面即可。

### 方式二：从源码目录安装（开发用）

```bash
git clone https://github.com/chuilian/dsh-session-beautify.git
dsh plugin --profile <profile> add link:/absolute/path/to/dsh-session-beautify
```

`link:` 方式的登记分散在三处，漏改任何一处都会被下次 `pnpm install` 顶掉：

**1. `~/.dsh/profiles/<profile>/package.json`** —— 两处都要改：

```json
{
  "dependencies": {
    "dsh-session-beautify": "link:/absolute/path/to/dsh-session-beautify"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "...原有的 bundle 保持不变...",
        "dsh-session-beautify"
      ]
    }
  }
}
```

**2. `~/.dsh/profiles/<profile>/pnpm-lock.yaml`** 的 `importers` 段：

```yaml
      dsh-session-beautify:
        specifier: link:/absolute/path/to/dsh-session-beautify
        version: link:../../plugins/dsh-session-beautify
```

**3. `~/.dsh/profiles/<profile>/node_modules/dsh-session-beautify`** —— 指向源码目录的**相对**软链：

```bash
cd ~/.dsh/profiles/<profile>/node_modules
ln -s ../../../plugins/dsh-session-beautify dsh-session-beautify
```

改完按上面三处逐条核对，再重启 DSH。

> ⚠️ **装完之后不要在同一个 profile 里跑 `pnpm install`。**
> 它会按 lock 重算 `node_modules`，把 `link:` 软链顶回 registry 版本。
> 如果你的插件管理器报 `ERR_PNPM_RESOLUTION_POLICY_VIOLATIONS_UNHANDLED`
> （`minimumReleaseAge` 策略缺 `no handleResolutionPolicyViolations` 回调），
> 用上面的方式二手工登记即可绕过。

### 安装后验证

1. 刷新页面。
2. 任意会话行的右键菜单中应出现 **「自定义外观」**。
3. 选一个颜色点「完成」，该会话标题应变色；刷新页面后仍在。
4. 右键侧栏里的**工作区行**，菜单里同样有「自定义外观」，选中后该工作区名称变色。
5. 设置面板左侧应出现 **「会话外观」** 一栏，里面有概览 / 预设 / 规则 / 主题包 / 数据五个页签。

若页面显示 "Failed to load plugins"，通常是上面三处只改了一处。


## 使用

1. 在侧栏里右键任意一个会话，或任意一个工作区行
2. 菜单里点「自定义外观」
3. 调颜色 / 发光 / 粗细 / 阴影，下方预览实时更新
4. 点「完成」（「清除自定义」还原）

## 明确不做

| 不做 | 原因 |
|---|---|
| 图标 | 会话行首格是官方状态灯（待交互 / 运行中 / 完成），没有图标位 |
| 字体描边 | 描边会溢出到旁边的时间戳，需要额外 CSS 才能压住，收益不抵麻烦 |
| 全局默认外观 | 每个会话要么有自己的外观，要么命中一条规则，要么没有，不做兜底 |
| 跨端同步 | 样式表刻意留在浏览器本地，两台设备各管各的 |
| 工作区整行底色 | 只染名称，避免和宿主的 hover/选中底色打架 |
| 改写宿主的行 | 插件只写 inline style、只画进宿主给的座位，绝不自己重画这棵树 |

## 开发

```bash
npm test        # 69 个用例：外观模型（纯逻辑）+ bundle 契约（vm 沙箱）
```

测试分两层：

- `tests/core.test.js` —— 纯逻辑：样式模型、规则匹配、预设、文档归一化、主题包契约、颜色换算、事实层、撤销重做、往 DOM 上写样式
- `tests/bundle.test.js` —— bundle 契约：只 require 白名单里的平台模块、座位形状正确、服务缺失时不崩

## 许可

[MIT](./LICENSE)
