# Tracebench · Agent 可观测性与评测工作台

在同一批输入上对比两个 Agent 版本，查看模型和工具调用，并从失败断言跳到对应步骤。记录和评测结果保存在本地 SQLite。

## 启动

需要 Node.js 24 或更新版本。

```sh
npm ci
npm run build
npm start
```

打开 http://localhost:3001。开发时分别运行 `npm run api` 和 `npm run dev`，默认用 Vite 转发 API。生产运行时可以用 `PORT` 修改端口，用 `WORKBENCH_DB` 指定 SQLite 文件路径。默认数据文件在 `data/workbench.sqlite`。

## 用两分钟演示回归

1. 打开 **Comparisons**。基线检索两篇文档，候选版本检索一篇。初始示例中，候选版本在 **List keys and state reset** 缺少一条引用断言。
2. 展开该行，点击失败断言，查看候选版本的 `retrieve_documents` 调用。再从基线打开检索步骤，对比两边实际得到的文档。
3. 从 **Traces** 打开 **Retrieval timeout example**。工具超时显示为运行错误，缺少引用显示为断言失败。
4. 从某次运行选择 **Add to evaluation set**，填写一条工具调用或字段断言并保存。回到 **Comparisons** 重跑，新结果会标明更新后的评测集版本。

参考语料来自公开的 React 文档。[渲染列表](https://react.dev/learn/rendering-lists) · [保留和重置状态](https://react.dev/learn/preserving-and-resetting-state) · [使用 Effect 同步](https://react.dev/learn/synchronizing-with-effects)

演示使用确定性的本地检索和答案拼接，步骤耗时是模拟值。无需 API Key。导入的调用链可以作为新用例的输入，重放由内置参考 Agent 执行。当前服务适合本地演示。部署到公共网络前需添加认证和访问控制。

## v1.1 对比已记录的运行

1. 在 **Traces → Import one trace** 导入下方 JSON。文件上限为 256 KB，每条记录需要唯一 ID。使用实际数据前请移除密钥和个人信息。
2. 打开 **Comparisons → Score recorded traces**，选择 `agent-v1` 和 `external-v1`，点击 **Run comparison**。新数据库的三个示例中，只有 **Effect cleanup** 的输入与导入记录相同。它会显示为运行错误，另外两条可展开查看缺失版本。
3. 使用 **Regressions** 或 **Errors** 筛选，展开用例检查输出和调用步骤。通过 **Saved comparisons** 查看历史快照。已有旧数据库若缺少基线，可先执行一次 **Run reference agent**。

记录模式按版本和完整输入匹配，每组取 `createdAt` 最新的一条，直接检查已有输出与步骤。缺少任一版本的用例不计入通过率和平均耗时。没有可比较的用例时返回 422。内置示例耗时始终为模拟值。字段断言会打开对应类型的唯一步骤，存在多个可能来源时打开根节点。

功能设计参考了 [Phoenix](https://github.com/Arize-ai/phoenix) 的数据集实验和 [Langfuse](https://github.com/langfuse/langfuse) 的调用记录评估。导入格式使用本项目的 JSON 结构。运行 `npm test` 可检查配对、回归与步骤定位。

## 接收外部运行记录

`POST /api/traces` 接收一条完整的运行记录。步骤按父节点在前传入，第一步是唯一根节点。输入格式定义见 [domain.ts](./domain.ts)。

```json
{
  "id": "example-run-001",
  "title": "Example run",
  "version": "external-v1",
  "input": "When does effect cleanup run?",
  "createdAt": "2026-01-01T00:00:00Z",
  "output": null,
  "spans": [
    {
      "id": "root",
      "parentId": null,
      "name": "agent",
      "kind": "agent",
      "ms": 500,
      "status": "error",
      "input": "When does effect cleanup run?",
      "output": "Tool timed out"
    }
  ]
}
```
