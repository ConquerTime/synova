# kb-skills

公开的 KB 级 Agent skill 源。`synova init` 会把 manifest 中列出的 skill 写入知识库的 `.agents/skills/<name>/`；`synova sync` 对比源与本地副本，默认只展示 diff，不会静默覆盖用户改动。

## 结构

```
kb-skills/
  manifest.json          # 收录清单；可以是空数组
  <skill-name>/
    SKILL.md             # 必需，含 name/description frontmatter
    ...                  # 可选的其他说明文件
```

`manifest.json` 格式：

```json
{
  "version": 1,
  "skills": [
    { "name": "synova-kb", "path": "synova-kb", "description": "..." }
  ]
}
```

- `name`：写入 `.agents/skills/` 下的目录名，必须唯一且只含小写字母、数字与 `-`。
- `path`：相对 `kb-skills/` 的源目录。
- 收录哪些 skill 由维护者配置；空清单（`"skills": []`）同样有效。

同步规则：

- 新增文件与内容变化会显示为 diff；默认不写入。
- `synova sync --write` 才会写回。
- 本地额外安装、且不在 manifest 中的 skill 不会被删除或修改。