import { parseArgs } from 'node:util';
import { CliError } from './errors.js';
import { MIN_NODE_MAJOR } from './node-version.js';

export const COMMANDS = ['init', 'start', 'update', 'sync', 'doctor', 'queue', 'plan', 'study', 'palace'];

const HELP_FLAG = { help: { type: 'boolean', short: 'h' } };
const VERSION_FLAG = { version: { type: 'boolean', short: 'v' } };

const OPTION_SPECS = {
  start: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    kb: { type: 'string' },
    host: { type: 'string' },
    port: { type: 'string' },
    'no-open': { type: 'boolean' },
    'runtime-version': { type: 'string' },
    'runtime-tarball': { type: 'string' },
  },
  init: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    'no-git': { type: 'boolean' },
    force: { type: 'boolean' },
    'set-default': { type: 'boolean' },
  },
  update: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    'runtime-version': { type: 'string' },
    'runtime-tarball': { type: 'string' },
    force: { type: 'boolean' },
  },
  sync: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    kb: { type: 'string' },
    write: { type: 'boolean' },
    check: { type: 'boolean' },
  },
  doctor: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    kb: { type: 'string' },
    port: { type: 'string' },
  },
  queue: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    kb: { type: 'string' },
    json: { type: 'boolean' },
    status: { type: 'string' },
    path: { type: 'string' },
    note: { type: 'string' },
    anchor: { type: 'string' },
    heading: { type: 'string' },
    'heading-id': { type: 'string' },
    quote: { type: 'string' },
    intent: { type: 'string' },
    kind: { type: 'string' },
    plan: { type: 'string' },
    target: { type: 'string' },
    channel: { type: 'string' },
    summary: { type: 'string' },
    files: { type: 'string' },
    question: { type: 'string' },
  },
  plan: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    kb: { type: 'string' },
    json: { type: 'boolean' },
    status: { type: 'string' },
    doc: { type: 'string' },
    key: { type: 'string' },
    index: { type: 'string' },
    done: { type: 'boolean' },
    undone: { type: 'boolean' },
    'enroll-review': { type: 'boolean' },
  },
  study: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    kb: { type: 'string' },
    json: { type: 'boolean' },
    plan: { type: 'string' },
  },
  palace: {
    ...HELP_FLAG,
    ...VERSION_FLAG,
    kb: { type: 'string' },
    json: { type: 'boolean' },
  },
};

export const HELP_TEXT = `Synova · 星脑 CLI

用法:
  synova [start] [options]      启动 Companion App（默认命令）
  synova init [dir] [options]   生成 KB 骨架、AGENTS.md 与 skills
  synova update [options]       更新 App 运行时，不改动 KB
  synova sync [options]         对比并同步 AGENTS.md / skills
  synova doctor [options]       检查 Node、KB、配置、运行时与端口
  synova queue <子命令>         离线读写修订队列（修订项交接）
  synova plan <子命令>          离线查看与推进学习计划
  synova study brief            聚合学习计划、待处理伴学条目与弱点作为开场包
  synova palace validate        扫描知识库或指定范围的宫殿围栏（离线校验）

queue 子命令:
  synova queue list             列出修订项（--status / --path / --kind / --plan，--json）
  synova queue show <id>        查看单条修订项详情与四层护栏（--json）
  synova queue add <文档>       为指定文档新增修订项（--note 必填，--kind / --plan，--json）
  synova queue apply <id>       Agent 完成后上报变更摘要与改动文件
  synova queue ask <id>         Agent 缺少事实或意图歧义时提交追问

plan 子命令:
  synova plan list              列出学习计划（--status active|paused|completed|all，--json）
  synova plan show <计划>       查看计划阶段、双进度与检查点（--json）
  synova plan check <计划>      更新文档学习态（--doc 相对路径 --status learned|in_progress|...）
  synova plan checkpoint <计划> 勾选/取消实践检查点（--key 1.1 或 --index 1.1，--done/--undone）

study 子命令:
  synova study brief            聚合活跃计划进度、当前阶段、待处理伴学条目与弱点（--plan，--json）

palace 子命令:
  synova palace validate [路径] 校验宫殿围栏；不给路径扫整库，给文件或目录只扫该范围（--json）

通用:
  -h, --help      显示帮助
  -v, --version   显示版本

start 选项:
  --kb <path>                  知识库根目录
  --host <host>                监听地址（默认 127.0.0.1，仅本机访问）
  --port <port>                端口（默认从 3210 起，被占用时自动顺延）
  --no-open                    不自动打开浏览器
  --runtime-version <version>  指定运行时版本（默认与 CLI 同版本）
  --runtime-tarball <path>     使用本地运行时 tarball（开发/离线验证）

init 选项:
  --no-git                     不执行 git init
  --force                      目标非空时仍继续；只补齐缺失/空文件，不覆盖非空文件
  --set-default                把这个 KB 写入用户默认配置

update 选项:
  --runtime-version <version>  指定要安装的运行时版本
  --runtime-tarball <path>     从本地 tarball 安装（开发/离线验证）
  --force                      即使版本已安装也重新安装

sync 选项:
  --kb <path>                  知识库根目录
  --write                      应用 diff（默认只展示，不写入）
  --check                      只检查，不改动（默认行为）

doctor 选项:
  --kb <path>                  知识库根目录
  --port <port>                检查起始端口（默认 3210）

queue 选项:
  --kb <path>                  知识库根目录（优先级同其他命令）
  --json                       输出机器可读 JSON
  --status <状态>              list 过滤：open / needs-info / applied / resolved / dismissed
  --path <相对路径>            list 过滤：只显示指定文档的修订项
  --note <文本>                add 必填：一句话修订备注
  --anchor <类型>              add 锚点：document（默认）/ section / selection
  --heading <标题>             section / selection 锚点的小节标题
  --heading-id <id>            section / selection 锚点的稳定标题 ID
  --quote <摘录>               selection 锚点的原文摘录
  --intent <芯片>              可选意图：deepen / verify / distill-wiki / fix-link / explain / analogy / practice / check-understanding / pitfall-note
  --kind <类型>                add/list 过滤：revision / question / note
  --plan <计划>                add/list 过滤：关联学习计划 id 或 slug
  --target <wiki 路径>         sources 修订项的目标 wiki 文档
  --channel <渠道>             add 来源渠道（默认 cli）
  --summary <文本>             apply 必填：变更摘要
  --files <a.md,b.md>          apply 可选：改动文件列表
  --question <文本>            ask 必填：追问问题

plan 选项:
  --kb <path>                  知识库根目录
  --json                       输出机器可读 JSON
  --status <状态>              list 过滤：active / paused / completed / all
  --doc <相对路径>             check 必填：核心文档相对路径
  --status <学习态>            check 必填：learned / in_progress / not_started / archived
  --enroll-review              check 标记 learned 时激活次日 FSRS 复习
  --key <检查点>               checkpoint 必填：如 1.1（也可用 --index）
  --index <阶段.序号>          checkpoint 的 ckey 等价写法
  --done / --undone            checkpoint 勾选或取消

study 选项:
  --kb <path>                  知识库根目录
  --json                       输出机器可读 JSON
  --plan <计划>                只聚合指定计划（id 或 slug）

palace 选项:
  --kb <path>                  知识库根目录
  --json                       输出机器可读 JSON

环境变量:
  KB_ROOT                      KB 根目录（低于 --kb，高于当前目录）
  SYNOVA_HOME                  运行时与缓存目录（默认 ~/.synova）
  SYNOVA_CONFIG_DIR            用户配置目录（默认 ~/.config/synova）
  SYNOVA_RUNTIME_TARBALL       本地运行时 tarball
  SYNOVA_RUNTIME_VERSION       运行时版本

知识库解析优先级:
  --kb > KB_ROOT > 当前目录（含 sources/wiki/self/spaces 之一）> 用户配置

要求 Node.js >= ${MIN_NODE_MAJOR}。`;

function parsePort(value, label) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new CliError(`${label} 必须是 1-65535 之间的整数，收到：${value}`);
  }
  return num;
}

function normalizeOptions(command, values) {
  switch (command) {
    case 'start':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        kb: values.kb,
        host: values.host,
        port: values.port === undefined ? undefined : parsePort(values.port, '--port'),
        open: !values['no-open'],
        runtimeVersion: values['runtime-version'],
        runtimeTarball: values['runtime-tarball'],
      };
    case 'init':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        noGit: Boolean(values['no-git']),
        force: Boolean(values.force),
        setDefault: Boolean(values['set-default']),
      };
    case 'update':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        runtimeVersion: values['runtime-version'],
        runtimeTarball: values['runtime-tarball'],
        force: Boolean(values.force),
      };
    case 'sync':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        kb: values.kb,
        write: Boolean(values.write),
        check: Boolean(values.check),
      };
    case 'doctor':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        kb: values.kb,
        port: values.port === undefined ? undefined : parsePort(values.port, '--port'),
      };
    case 'queue':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        kb: values.kb,
        json: Boolean(values.json),
        status: values.status,
        path: values.path,
        note: values.note,
        anchor: values.anchor,
        heading: values.heading,
        headingId: values['heading-id'],
        quote: values.quote,
        intent: values.intent,
        kind: values.kind,
        plan: values.plan,
        target: values.target,
        channel: values.channel,
        summary: values.summary,
        files: values.files,
        question: values.question,
      };
    case 'plan':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        kb: values.kb,
        json: Boolean(values.json),
        status: values.status,
        doc: values.doc,
        key: values.key,
        index: values.index,
        done: Boolean(values.done),
        undone: Boolean(values.undone),
        enrollReview: Boolean(values['enroll-review']),
      };
    case 'study':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        kb: values.kb,
        json: Boolean(values.json),
        plan: values.plan,
      };
    case 'palace':
      return {
        help: Boolean(values.help),
        version: Boolean(values.version),
        kb: values.kb,
        json: Boolean(values.json),
      };
    default:
      throw new CliError(`未知命令：${command}`);
  }
}

export function parseCliArgs(argv) {
  if (argv.length === 0) {
    return { command: 'start', options: normalizeOptions('start', {}), positionals: [] };
  }

  const [first, ...rest] = argv;
  if (first === '--help' || first === '-h') {
    return { command: 'help', options: {}, positionals: [] };
  }
  if (first === '--version' || first === '-v' || first === '-V') {
    return { command: 'version', options: {}, positionals: [] };
  }

  let command;
  let commandArgs;
  if (first.startsWith('-')) {
    command = 'start';
    commandArgs = argv;
  } else if (COMMANDS.includes(first)) {
    command = first;
    commandArgs = rest;
  } else {
    throw new CliError(`未知命令：${first}`, {
      hint: '运行 synova --help 查看可用命令。',
    });
  }

  let parsed;
  try {
    parsed = parseArgs({
      args: commandArgs,
      options: OPTION_SPECS[command],
      allowPositionals: true,
      strict: true,
    });
  } catch (err) {
    throw new CliError(`参数无效：${err.message}`, {
      hint: '运行 synova --help 查看可用参数。',
    });
  }

  const positionals = parsed.positionals;
  if (command === 'queue') {
    if (positionals.length < 1 || positionals.length > 2) {
      throw new CliError('queue 需要子命令：list / show / add / apply / ask', {
        hint: '运行 synova --help 查看 queue 用法。',
      });
    }
  } else if (command === 'plan') {
    if (positionals.length < 1 || positionals.length > 2) {
      throw new CliError('plan 需要子命令：list / show / check / checkpoint', {
        hint: '运行 synova --help 查看 plan 用法。',
      });
    }
  } else if (command === 'study') {
    if (positionals.length !== 1 || positionals[0] !== 'brief') {
      throw new CliError('study 仅支持子命令：brief', {
        hint: '运行 synova --help 查看 study 用法。',
      });
    }
  } else if (command === 'palace') {
    if (positionals.length < 1 || positionals.length > 2) {
      throw new CliError('palace 需要子命令：validate [路径]', {
        hint: '运行 synova --help 查看 palace 用法。',
      });
    }
  } else if (command !== 'init' && positionals.length > 0) {
    throw new CliError(`命令 ${command} 不接受位置参数：${positionals.join(' ')}`);
  }
  if (command === 'init' && positionals.length > 1) {
    throw new CliError('init 只能指定一个目标目录');
  }

  const options = normalizeOptions(command, parsed.values);
  if (command === 'sync' && options.write && options.check) {
    throw new CliError('--write 与 --check 不能同时使用');
  }

  return { command, options, positionals };
}
