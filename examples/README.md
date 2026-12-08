# Examples

这里是**示例产物**，不是你的工作区内容。

`smoke-test/` 保存了 2026-06-05 维护者跑通首次摄入（`inbox/first-note.md → wiki`）和 PDF 摄入（`inbox/sample-ai-workspace.pdf → wiki`）时生成的完整产物链，供你对照：装好之后跑同样的试跑（见 `SMOKE-TEST.md`），agent 生成的文件结构应该和这里类似。`knowledge-lifecycle-cycle-top/` 用一个真实研究案例解释为什么母案例不能冒充独立确认，以及 draft Pattern 何时才能进入日常加载。

| 目录 | 对应真实位置 | 内容 |
|------|--------------|------|
| `smoke-test/wiki/` | `wiki/` | raw / sources / concepts / explorations 四层摄入产物 |
| `smoke-test/output/` | `output/` | 摄入报告和 wiki 优先读取验证 |
| `knowledge-lifecycle-cycle-top/` | 独立测试工作区 | Source → Exploration → Pattern 的晋级边界与加载结果 |
| `starter/` | 工作区根目录 | 宁德时代完整例子：研究 → 假设 H0 → 证据；一份 AI 一线日报示例（`--starter` 时安装） |

`starter/` 是入门例子（宁德时代：一份研究、一条假设 H0、四条证据；外加一份 2026-12-08 的 AI 一线日报示例，含播客、推文和官方博客；一个播客进 wiki 的示例：原文、中文摘要、概念页，原文是 pod2wiki 仓库里的虚构逐字稿；宁德时代的 wiki 公司档案，页面结构来自 karpathy-claude-wiki 的模板），目录结构和工作区一样。一键安装脚本（或安装器加 `--starter`）会把它复制进你的工作区，文件顶部都有 `example: true`；不加 `--starter` 时不复制。

`smoke-test/` 和 `knowledge-lifecycle-cycle-top/` 不会被安装器复制，也不参与任何流程。`starter/` 被安装脚本用到，不要删；其他两个看完可以删掉，不影响系统运行。

<!-- 文件说明：示例产物说明，与用户工作区内容区分。 -->
