window.__ModuleLoader__.load({
  id: 'dsh-memory-core',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const ENTRY_FALLBACK = 'include:memory-core-bridge'

    const inputStyle = {
      width: '100%',
      boxSizing: 'border-box',
      padding: '8px 10px',
      borderRadius: 8,
      border: '1px solid var(--dsw-alias-border-l2, #475569)',
      background: 'var(--dsw-alias-bg-l1, transparent)',
      color: 'var(--dsw-alias-text-l1, inherit)',
      font: 'inherit',
    }
    const hintStyle = {
      color: 'var(--dsw-alias-text-l3, #94a3b8)',
      fontSize: 12,
      lineHeight: 1.5,
    }
    const rowStyle = { display: 'grid', gap: 6 }
    const labelStyle = { fontWeight: 600, fontSize: 13 }

    function Help({ text }) {
      const [open, setOpen] = React.useState(false)
      return h('span', {
        style: { position: 'relative', display: 'inline-flex', flex: '0 0 auto' },
        onMouseEnter: () => setOpen(true),
        onMouseLeave: () => setOpen(false),
      }, [
        h('span', {
          key: 'icon',
          role: 'button',
          tabIndex: 0,
          'aria-label': '说明',
          onClick: (event) => {
            event.preventDefault()
            setOpen((value) => !value)
          },
          onFocus: () => setOpen(true),
          onBlur: () => setOpen(false),
          style: {
            width: 15,
            height: 15,
            borderRadius: '50%',
            border: '1px solid var(--dsw-alias-text-l3, #94a3b8)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 10,
            lineHeight: 1,
            color: 'var(--dsw-alias-text-l3, #94a3b8)',
            cursor: 'help',
          },
        }, '?'),
        open ? h('span', {
          key: 'tip',
          role: 'tooltip',
          style: {
            position: 'absolute',
            top: '100%',
            left: 0,
            marginTop: 6,
            zIndex: 50,
            width: 260,
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid var(--dsw-alias-border-l2, #334155)',
            background: 'var(--dsw-alias-bg-l1, #0f172a)',
            color: 'var(--dsw-alias-text-l1, #e2e8f0)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
            fontSize: 12,
            lineHeight: 1.5,
            whiteSpace: 'normal',
            textAlign: 'left',
          },
        }, text) : null,
      ])
    }

    function Switch({ checked, onChange, label, disabled = false }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked === true,
        'aria-label': label,
        disabled,
        onClick: () => onChange(!checked),
        style: {
          width: 40,
          height: 22,
          padding: 2,
          borderRadius: 999,
          border: 'none',
          background: checked ? '#22c55e' : '#64748b',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.5 : 1,
          position: 'relative',
          flex: '0 0 auto',
          transition: 'background 0.15s',
        },
      }, h('span', {
        style: {
          position: 'absolute',
          top: 2,
          left: checked ? 20 : 2,
          width: 18,
          height: 18,
          borderRadius: '50%',
          background: '#fff',
          transition: 'left 0.15s',
          boxShadow: '0 1px 2px rgba(0, 0, 0, 0.25)',
        },
      }))
    }

    function ToggleRow({ label, help, checked, onChange, disabled = false }) {
      return h('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          minHeight: 28,
        },
      }, [
        h('div', {
          key: 'label',
          style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
        }, [
          h('span', { key: 'text', style: labelStyle }, label),
          help ? h(Help, { key: 'help', text: help }) : null,
        ]),
        h(Switch, { checked, onChange, label, disabled }),
      ])
    }

    function Row({ label, hint, help, children }) {
      return h('label', { style: rowStyle }, [
        h('span', { key: 'label', style: { ...labelStyle, display: 'inline-flex', alignItems: 'center', gap: 6 } }, [
          label,
          help ? h(Help, { key: 'help', text: help }) : null,
        ]),
        children,
        hint ? h('small', { key: 'hint', style: hintStyle }, hint) : null,
      ])
    }

    function Metric({ label, value }) {
      return h('div', {
        style: {
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 12,
          fontSize: 13,
        },
      }, [
        h('span', { key: 'label', style: hintStyle }, label),
        h('strong', { key: 'value' }, String(value)),
      ])
    }

    return {
      inject: ['slots', 'configForms', 'locale'],
      apply(ctx) {
        ctx.effect(() =>
          ctx.locale.register('memoryCore', {
            en: {
              nav: 'Memory Core',
              title: 'Memory Core bridge',
              description: 'Connect DeepSeek Harness to the local memory-core service. The token is stored by DSH credentials under the reference name below and is never written to configuration.',
              baseUrl: 'Service URL',
              tokenRef: 'Credential reference',
              tokenHint: 'Default: MEMORY_CORE_TOKEN. The plugin resolves it from DSH credentials or the launch environment before every request.',
              capture: 'Capture turns',
              injectSnapshot: 'Inject memory on the first step',
              timeoutMs: 'Request timeout (ms)',
              save: 'Save',
              saving: 'Saving…',
              saved: 'Saved.',
              rejected: 'The Host rejected the change.',
              loading: 'Loading configuration…',
              unavailable: 'This entry is not available in the current profile.',
              saveFailed: 'Save failed',
              serviceStatus: 'Service status',
              connected: 'Connected',
              disconnected: 'Not connected',
              warning: 'Connected, needs attention',
              issueLastBatchFailed: 'Last batch failed or was aborted',
              issueLlmFallback: 'LLM extraction fell back to rules',
              issueMissingDigest: 'No digest has been generated yet',
              refresh: 'Refresh',
              episodes: 'Episodes (active/total)',
              coldArchive: 'Cold / archived',
              vectorIndex: 'Vector index',
              pendingInbox: 'Pending inbox',
              persons: 'People (global)',
              workspaces: 'Non-empty workspaces',
              digests: 'Digests',
              lastBatch: 'Last batch',
              lastDigest: 'Last digest',
              never: 'never',
              connection: 'Connection',
              scheduleTitle: 'Schedule & batching',
              scheduleEnabled: 'Nightly batch',
              scheduleAt: 'Run at (HH:MM)',
              catchUp: 'Catch up missed runs',
              gapMinutes: 'Segment gap (minutes)',
              maxMessagesPerEpisode: 'Max messages per episode',
              budgetTokens: 'Context budget (tokens)',
              maxEpisodes: 'Retrieved episodes',
              saveSchedule: 'Save schedule',
              scheduleSaved: 'Schedule saved.',
              nextRun: 'Next run',
              scheduleDisabled: 'Disabled',
              retentionTitle: 'Retention',
              hotDays: 'Hot days',
              archiveAfterDays: 'Archive after (days, 0 = unlimited)',
              saveRetention: 'Save retention',
              retentionSaved: 'Retention saved.',
              retentionHint: 'After hot days, the full transcript moves to cold storage while the title, summary, and citation stay; after archive days it is only marked archived and never deleted. Set 0 to never archive.',
              helpBaseUrl: 'Address of the memory-core service. Capture, retrieval, status, and all tools use it; a wrong URL makes the plugin look offline.',
              helpTokenRef: 'Name of the credential holding the service token. The value stays in DSH credentials or the environment; changing the name does not change the stored secret.',
              helpCapture: 'When on, every turn writes user/assistant text into memory-core. When off, existing memories remain but new turns are not captured.',
              helpInject: 'Inject core memory, recent digests, and relevant episodes on the first step of a session. Off means memory is only reachable through tools.',
              helpTimeout: 'Per-request timeout for capture and retrieval. A timeout skips injection and never blocks the turn.',
              helpScheduleEnabled: 'Run the nightly consolidation batch. When off, only manual runs or startup catch-up process pending messages.',
              helpScheduleAt: 'Local daily run time. Saving reschedules the timer immediately, without restarting the service.',
              helpCatchUp: 'After downtime, run the latest missed nightly batch once when the service starts.',
              helpGap: 'Messages separated by more than this many minutes start a new episode during batch segmentation.',
              helpMaxMessages: 'Maximum messages merged into one episode; larger turns split into multiple episodes.',
              helpBudget: 'Maximum tokens injected as memory context per turn. Higher budgets improve recall but cost more tokens.',
              helpMaxEpisodes: 'Maximum number of cited episodes injected per turn.',
              helpHotDays: 'After this many days, episode details move to the cold table. Summaries, citations, and indexes stay; deep queries can still read them.',
              helpArchiveDays: 'After this many days, cold episodes are archived. Fill 0 to never archive (unlimited). Archive is a tier change, never deletion.',
              maintenanceTitle: 'Backup & maintenance',
              helpMaintenance: 'Export creates a consistent snapshot plus JSONL and checksum. Vector rebuild re-embeds missing/stale episodes and backs up the DB first.',
              backupNow: 'Export backup',
              backupRunning: 'Exporting…',
              backupCreated: 'Backup created',
              backupFailed: 'Backup failed',
              latestBackups: 'Latest backups',
              noBackups: 'No backups yet.',
              rebuildTitle: 'Vector rebuild',
              helpRebuild: 'Checks the current model/dimension against stored vectors; missing or stale vectors are re-embedded. Old vectors are ignored while rebuilding.',
              rebuildNow: 'Rebuild vectors',
              rebuildRunning: 'Rebuilding…',
              rebuildNone: 'No missing or stale vectors.',
              rebuildDone: 'Rebuild complete',
              rebuildFailed: 'Rebuild failed',
              currentVector: 'Current',
              missingVectors: 'missing',
              staleVectors: 'stale',
              modelUnavailable: 'Embedding model unavailable',
              importTitle: 'Import backup',
              helpImport: 'Choose the manifest and JSONL from an export. They are verified and imported into a new DB; the live DB is never overwritten.',
              importHint: 'Select the manifest .json and the memory-export .jsonl together.',
              importRunning: 'Importing…',
              importDone: 'Imported to a new DB',
              importFailed: 'Import failed',
              importSwitchHint: 'Switching stops the service, backs up the current DB, swaps in the imported DB, and restarts automatically.',
              importChoose: 'Choose manifest + JSONL',
              switchNow: 'Switch & restart',
              switchConfirm: 'This stops memory-core, backs up the current DB, swaps in the imported DB, and restarts. Continue?',
              switchRunning: 'Switching and restarting…',
              switchDone: 'Switched and restarted.',
              switchFailed: 'Switch failed',
            },
            zh: {
              nav: 'Memory Core',
              title: 'Memory Core 记忆桥',
              description: '把 DeepSeek Harness 接到本地 memory-core 服务。令牌由 DSH 凭据服务按下面的引用名保存，不会写进配置文件。',
              baseUrl: '服务地址',
              tokenRef: '凭据引用名',
              tokenHint: '默认 MEMORY_CORE_TOKEN；每次请求前从 DSH 凭据或启动环境解析。',
              capture: '采集回合',
              injectSnapshot: '首步注入记忆',
              timeoutMs: '请求超时（毫秒）',
              save: '保存',
              saving: '保存中…',
              saved: '已保存。',
              rejected: 'Host 拒绝了这次修改。',
              loading: '正在读取配置…',
              unavailable: '当前 profile 中没有这个条目。',
              saveFailed: '保存失败',
              serviceStatus: '服务状态',
              connected: '已连接',
              disconnected: '未连接',
              warning: '已连接，有告警',
              issueLastBatchFailed: '最近批次失败或被中止',
              issueLlmFallback: 'LLM 抽取降级为规则',
              issueMissingDigest: '尚未生成摘要',
              refresh: '刷新',
              episodes: '情节（活跃/总数）',
              coldArchive: '冷层 / 归档',
              vectorIndex: '向量索引',
              pendingInbox: '待处理 inbox',
              persons: '人物（全局）',
              workspaces: '非空工作区',
              digests: '摘要数',
              lastBatch: '最近批次',
              lastDigest: '最近摘要',
              never: '暂无',
              connection: '连接',
              scheduleTitle: '定时与批次',
              scheduleEnabled: '夜间批次',
              scheduleAt: '执行时间（HH:MM）',
              catchUp: '错过补跑',
              gapMinutes: '切段间隔（分钟）',
              maxMessagesPerEpisode: '单段最大消息数',
              budgetTokens: '上下文预算（token）',
              maxEpisodes: '召回情节数',
              saveSchedule: '保存定时设置',
              scheduleSaved: '定时设置已保存。',
              nextRun: '下次运行',
              scheduleDisabled: '已关闭',
              retentionTitle: '保留策略',
              hotDays: '热层天数',
              archiveAfterDays: '归档天数（0 = 无上限）',
              saveRetention: '保存保留策略',
              retentionSaved: '保留策略已保存。',
              retentionHint: '超过热层天数后，完整正文移到冷层保存，标题、摘要和出处仍保留；再超过归档天数只标记为归档，永远不会删除。填 0 表示永不归档。',
              helpBaseUrl: 'memory-core 服务的地址。采集、检索、状态页和所有工具都用它；填错会表现为服务离线。',
              helpTokenRef: '保存服务令牌的凭据引用名。令牌值在 DSH 凭据或环境变量里；只改名字不会改已保存的密钥。',
              helpCapture: '开启后每个回合把 user/assistant 文本写入 memory-core；关闭后已有记忆保留，但新回合不再采集。',
              helpInject: '会话首步注入核心记忆、最近摘要和相关情节；关闭后只能通过工具检索记忆。',
              helpTimeout: '采集与检索的单次请求超时。超时会跳过注入，不阻塞当前回合。',
              helpScheduleEnabled: '夜间自动整理批次。关闭后只有手动运行或服务重启补偿会处理 pending 消息。',
              helpScheduleAt: '每天执行整理的时间（服务时区）。保存后立即重排定时器，不需要重启服务。',
              helpCatchUp: '服务停机后，启动时是否补跑最近一次错过的夜间批次。',
              helpGap: '批次切段时，消息间隔超过多少分钟就另起一个 episode。',
              helpMaxMessages: '一个 episode 最多合并多少条消息；更大的回合会拆成多个 episode。',
              helpBudget: '每轮注入记忆上下文的最大 token 数。调高召回更充分，但更耗 token。',
              helpMaxEpisodes: '每轮最多注入几条带出处的相关情节。',
              helpHotDays: '超过多少天，episode 详情移入冷层表；摘要、出处和索引保留，深度检索仍能读到。',
              helpArchiveDays: '超过多少天，冷层 episode 归档；填 0 表示不归档（无上限）。归档只改层级，不删除。',
              maintenanceTitle: '备份与维护',
              helpMaintenance: '导出会生成一致性快照、JSONL 和校验和；向量重建会先备份，再重算缺失或过期的向量。',
              backupNow: '立即导出备份',
              backupRunning: '正在导出…',
              backupCreated: '备份已生成',
              backupFailed: '备份失败',
              latestBackups: '最近备份',
              noBackups: '还没有备份。',
              rebuildTitle: '向量重建',
              helpRebuild: '对比当前模型/维度与库里的向量；缺失或过期的会重新嵌入。重建期间旧向量会被过滤，不会混算。',
              rebuildNow: '重建向量',
              rebuildRunning: '正在重建…',
              rebuildNone: '没有缺失或过期的向量。',
              rebuildDone: '重建完成',
              rebuildFailed: '重建失败',
              currentVector: '当前',
              missingVectors: '缺失',
              staleVectors: '过期',
              modelUnavailable: '向量模型不可用',
              importTitle: '导入备份',
              helpImport: '选择导出目录里的 manifest 和 JSONL；校验后导入到新库，不会覆盖正在使用的库。',
              importHint: '同时选择 manifest 的 .json 和 memory-export 的 .jsonl。',
              importRunning: '正在导入…',
              importDone: '已导入到新库',
              importFailed: '导入失败',
              importSwitchHint: '切换会自动停服、备份当前库、换入导入库并重启。',
              importChoose: '选择 manifest + JSONL',
              switchNow: '切换并重启',
              switchConfirm: '这会停止 memory-core、备份当前库、换入导入库并重启。继续吗？',
              switchRunning: '正在切换并重启…',
              switchDone: '已切换并重启。',
              switchFailed: '切换失败',
            },
          }),
        )
        const t = ctx.locale.bind('memoryCore')

        function entryId() {
          const view = ctx.configForms.describe().getSnapshot().view
          const match = view?.namespaces?.find((item) =>
            String(item.ns ?? '').includes('memory-core-bridge'),
          )
          const candidates = [
            match?.ns,
            ENTRY_FALLBACK,
            'memory-core-bridge',
          ].filter(Boolean)
          for (const id of candidates) {
            try {
              const form = ctx.configForms.get(id)
              if (form.getSnapshot().status !== 'unavailable') return id
            } catch {
              // try the next identity shape
            }
          }
          return candidates[0]
        }

        function Section() {
          const [entry, setEntry] = React.useState(() => entryId())
          const [snapshot, setSnapshot] = React.useState(null)
          const [draft, setDraft] = React.useState(null)
          const [message, setMessage] = React.useState('')
          const [busy, setBusy] = React.useState(false)
          const [health, setHealth] = React.useState({ loading: true })
          const [coreConfig, setCoreConfig] = React.useState(null)
          const [configDraft, setConfigDraft] = React.useState(null)
          const [configMessage, setConfigMessage] = React.useState('')
          const [retentionMessage, setRetentionMessage] = React.useState('')
          const [configBusy, setConfigBusy] = React.useState(false)
          const [backups, setBackups] = React.useState([])
          const [backupBusy, setBackupBusy] = React.useState(false)
          const [backupMessage, setBackupMessage] = React.useState('')
          const [importBusy, setImportBusy] = React.useState(false)
          const [importMessage, setImportMessage] = React.useState('')
          const [importResult, setImportResult] = React.useState(null)
          const [switchBusy, setSwitchBusy] = React.useState(false)
          const [switchMessage, setSwitchMessage] = React.useState('')
          const fileInputRef = React.useRef(null)
          const [rebuild, setRebuild] = React.useState(null)
          const [rebuildMessage, setRebuildMessage] = React.useState('')

          const draftFrom = (data) => ({
            scheduleEnabled: data?.schedule?.enabled !== false,
            scheduleAt: data?.schedule?.at ?? '03:00',
            catchUp: data?.schedule?.catchUp !== false,
            gapMinutes: data?.batch?.gapMinutes ?? 30,
            maxMessagesPerEpisode: data?.batch?.maxMessagesPerEpisode ?? 12,
            budgetTokens: data?.context?.budgetTokens ?? 2500,
            maxEpisodes: data?.context?.maxEpisodes ?? 3,
            hotDays: data?.retention?.hotDays ?? 90,
            archiveDays: data?.retention?.archiveAfterDays == null ? 0 : data.retention.archiveAfterDays,
          })

          const loadHealth = async () => {
            setHealth((current) => ({ ...current, loading: true }))
            try {
              const res = await fetch('/api/dsh-memory-core/status', { cache: 'no-store' })
              const data = await res.json()
              setHealth({ loading: false, ...data })
            } catch (err) {
              setHealth({
                loading: false,
                connected: false,
                error: String(err?.message ?? err),
              })
            }
          }

          const loadCoreConfig = async () => {
            try {
              const res = await fetch('/api/dsh-memory-core/config', { cache: 'no-store' })
              const data = await res.json()
              if (data?.error) throw new Error(data.error)
              setCoreConfig(data)
              setConfigDraft(draftFrom(data))
            } catch (err) {
              setConfigMessage(`${t('saveFailed')}: ${String(err?.message ?? err)}`)
            }
          }

          const loadBackups = async () => {
            try {
              const res = await fetch('/api/dsh-memory-core/backups', { cache: 'no-store' })
              const data = await res.json()
              if (!Array.isArray(data)) throw new Error(data?.error ?? 'invalid response')
              setBackups(data)
            } catch (err) {
              setBackupMessage(`${t('backupFailed')}: ${String(err?.message ?? err)}`)
            }
          }

          const loadRebuild = async () => {
            try {
              const res = await fetch('/api/dsh-memory-core/rebuild-embeddings', { cache: 'no-store' })
              const data = await res.json()
              if (data?.error) throw new Error(data.error)
              setRebuild(data)
            } catch (err) {
              setRebuildMessage(`${t('rebuildFailed')}: ${String(err?.message ?? err)}`)
            }
          }

          React.useEffect(() => {
            loadHealth()
            loadCoreConfig()
            loadBackups()
            loadRebuild()
          }, [])

          React.useEffect(() => {
            if (rebuild?.status !== 'running') return undefined
            const timer = setInterval(async () => {
              try {
                const res = await fetch('/api/dsh-memory-core/rebuild-embeddings', { cache: 'no-store' })
                const data = await res.json()
                setRebuild(data)
                if (data.status !== 'running') {
                  loadHealth()
                  loadBackups()
                }
              } catch {
                // keep polling; the next tick retries
              }
            }, 1500)
            return () => clearInterval(timer)
          }, [rebuild?.status])

          React.useEffect(() => {
            const face = ctx.configForms.describe()
            const update = () => {
              const next = entryId()
              setEntry((current) => (current === next ? current : next))
            }
            update()
            return face.subscribe(update)
          }, [])

          React.useEffect(() => {
            let form
            try {
              form = ctx.configForms.get(entry)
            } catch (err) {
              setMessage(String(err?.message ?? err))
              return
            }
            const update = () => setSnapshot(form.getSnapshot())
            update()
            return form.subscribe(update)
          }, [entry])

          React.useEffect(() => {
            if (snapshot?.status === 'ready' && draft === null) {
              setDraft({ ...snapshot.value })
            }
          }, [snapshot, draft])

          if (!snapshot) {
            return h('div', { style: { padding: 24 } }, t('loading'))
          }
          if (snapshot.status === 'unavailable') {
            return h('div', { style: { padding: 24 } }, t('unavailable'))
          }
          if (!draft) {
            return h('div', { style: { padding: 24 } }, t('loading'))
          }

          const set = (key, value) =>
            setDraft((current) => ({ ...current, [key]: value }))

          const setConfig = (key, value) =>
            setConfigDraft((current) => ({ ...current, [key]: value }))

          const saveSchedule = async () => {
            if (!configDraft) return
            setConfigBusy(true)
            setConfigMessage('')
            try {
              const res = await fetch('/api/dsh-memory-core/config', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  schedule: {
                    enabled: configDraft.scheduleEnabled !== false,
                    at: configDraft.scheduleAt,
                    catchUp: configDraft.catchUp !== false,
                  },
                  batch: {
                    gapMinutes: Math.max(1, Math.min(1440, Number(configDraft.gapMinutes) || 30)),
                    maxMessagesPerEpisode: Math.max(1, Math.min(200, Number(configDraft.maxMessagesPerEpisode) || 12)),
                  },
                  context: {
                    budgetTokens: Math.max(1, Math.min(20000, Number(configDraft.budgetTokens) || 2500)),
                    maxEpisodes: Math.max(1, Math.min(20, Number(configDraft.maxEpisodes) || 3)),
                  },
                }),
              })
              const data = await res.json()
              if (data?.error) throw new Error(data.error)
              setCoreConfig(data)
              setConfigDraft(draftFrom(data))
              setConfigMessage(t('scheduleSaved'))
              loadHealth()
            } catch (err) {
              setConfigMessage(`${t('saveFailed')}: ${String(err?.message ?? err)}`)
            } finally {
              setConfigBusy(false)
            }
          }

          const saveRetention = async () => {
            if (!configDraft) return
            setConfigBusy(true)
            setRetentionMessage('')
            try {
              const res = await fetch('/api/dsh-memory-core/config', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  retention: {
                    hotDays: Math.max(1, Math.min(3650, Number(configDraft.hotDays) || 90)),
                    archiveAfterDays: (() => {
                      const days = Math.max(0, Math.min(36500, Number(configDraft.archiveDays) || 0))
                      return days === 0 ? null : days
                    })(),
                  },
                }),
              })
              const data = await res.json()
              if (data?.error) throw new Error(data.error)
              setCoreConfig(data)
              setConfigDraft(draftFrom(data))
              setRetentionMessage(t('retentionSaved'))
              loadHealth()
            } catch (err) {
              setRetentionMessage(`${t('saveFailed')}: ${String(err?.message ?? err)}`)
            } finally {
              setConfigBusy(false)
            }
          }

          const startBackup = async () => {
            setBackupBusy(true)
            setBackupMessage('')
            try {
              const res = await fetch('/api/dsh-memory-core/export', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
              })
              const data = await res.json()
              if (data?.error) throw new Error(data.error)
              setBackupMessage(`${t('backupCreated')}: ${data.outDir ?? ''}`)
              await loadBackups()
              loadHealth()
            } catch (err) {
              setBackupMessage(`${t('backupFailed')}: ${String(err?.message ?? err)}`)
            } finally {
              setBackupBusy(false)
            }
          }

          const handleImport = async (event) => {
            const input = event.target
            const files = Array.from(input.files ?? [])
            if (!files.length) return
            setImportBusy(true)
            setImportMessage('')
            setImportResult(null)
            try {
              const payload = []
              for (const file of files) {
                const dataUrl = await new Promise((resolve, reject) => {
                  const reader = new FileReader()
                  reader.onload = () => resolve(String(reader.result ?? ''))
                  reader.onerror = () => reject(new Error(`cannot read ${file.name}`))
                  reader.readAsDataURL(file)
                })
                payload.push({
                  name: file.name,
                  dataBase64: dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl,
                })
              }
              const res = await fetch('/api/dsh-memory-core/import', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ files: payload }),
              })
              const data = await res.json()
              if (data?.error) throw new Error(data.error)
              setImportResult(data)
            } catch (err) {
              setImportMessage(`${t('importFailed')}: ${String(err?.message ?? err)}`)
            } finally {
              setImportBusy(false)
              input.value = ''
            }
          }

          const handleSwitch = async () => {
            if (!importResult?.target) return
            if (!window.confirm(t('switchConfirm'))) return
            setSwitchBusy(true)
            setSwitchMessage(t('switchRunning'))
            try {
              const res = await fetch('/api/dsh-memory-core/switch', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ target: importResult.target }),
              })
              const data = await res.json()
              if (data?.error) throw new Error(data.error)
              const deadline = Date.now() + 60000
              while (Date.now() < deadline) {
                await new Promise((resolve) => setTimeout(resolve, 2000))
                try {
                  const status = await fetch('/api/dsh-memory-core/status', { cache: 'no-store' })
                  if (!status.ok) continue
                  const health = await status.json()
                  if (health.connected) {
                    setSwitchMessage(t('switchDone'))
                    setSwitchBusy(false)
                    setImportResult(null)
                    loadHealth()
                    loadBackups()
                    return
                  }
                } catch {}
              }
              throw new Error('restart timeout')
            } catch (err) {
              setSwitchMessage(`${t('switchFailed')}: ${String(err?.message ?? err)}`)
              setSwitchBusy(false)
            }
          }

          const startRebuild = async () => {
            setRebuildMessage('')
            try {
              const res = await fetch('/api/dsh-memory-core/rebuild-embeddings', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
              })
              const data = await res.json()
              if (data?.error) throw new Error(data.error)
              setRebuild(data)
            } catch (err) {
              setRebuildMessage(`${t('rebuildFailed')}: ${String(err?.message ?? err)}`)
            }
          }

          const save = async () => {
            setBusy(true)
            setMessage('')
            try {
              const form = ctx.configForms.get(entry)
              const ops = [
                { op: 'set', path: ['baseUrl'], value: String(draft.baseUrl ?? '') },
                { op: 'set', path: ['tokenRef'], value: String(draft.tokenRef ?? '') },
                { op: 'set', path: ['capture'], value: draft.capture !== false },
                { op: 'set', path: ['injectSnapshot'], value: draft.injectSnapshot !== false },
                {
                  op: 'set',
                  path: ['timeoutMs'],
                  value: Math.max(100, Math.min(60000, Number(draft.timeoutMs) || 2000)),
                },
              ]
              const accepted = await form.mutate(ops)
              setMessage(accepted ? t('saved') : t('rejected'))
              if (accepted) loadHealth()
            } catch (err) {
              setMessage(`${t('saveFailed')}: ${String(err?.message ?? err)}`)
            } finally {
              setBusy(false)
            }
          }

          const connected = health.connected === true
          const warn = connected && health.diagnostics?.level === 'warn'
          const level = health.loading ? 'loading' : !connected ? 'down' : warn ? 'warn' : 'ok'
          const statusColor = {
            loading: '#94a3b8',
            ok: '#22c55e',
            warn: '#eab308',
            down: '#ef4444',
          }[level]
          const statusLabel = level === 'loading'
            ? t('loading')
            : level === 'down'
              ? t('disconnected')
              : level === 'warn'
                ? t('warning')
                : t('connected')
          const issues = health.diagnostics?.issues ?? []
          const issueLabel = (code) => ({
            last_batch_failed: t('issueLastBatchFailed'),
            llm_fallback: t('issueLlmFallback'),
            missing_digest: t('issueMissingDigest'),
          }[code] ?? code)

          return h(
            'div',
            {
              style: {
                display: 'grid',
                gap: 18,
                maxWidth: 640,
                padding: '8px 0 24px',
                color: 'var(--dsw-alias-text-l1, inherit)',
              },
            },
            [
              h('div', { key: 'head', style: { display: 'grid', gap: 6 } }, [
                h('h2', { key: 'title', style: { margin: 0, fontSize: 18 } }, t('title')),
                h('p', { key: 'description', style: { ...hintStyle, margin: 0 } }, t('description')),
              ]),
              h('section', {
                key: 'status',
                style: {
                  display: 'grid',
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid var(--dsw-alias-border-l2, #334155)',
                  background: 'var(--dsw-alias-bg-l2, rgba(15, 23, 42, 0.35))',
                },
              }, [
                h('div', {
                  key: 'header',
                  style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
                }, [
                  h('div', {
                    key: 'statusline',
                    style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
                  }, [
                    h('span', {
                      key: 'dot',
                      style: {
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: statusColor,
                        boxShadow: `0 0 0 3px ${statusColor}33`,
                      },
                    }),
                    h('span', { key: 'label', style: hintStyle }, t('serviceStatus')),
                    h('strong', { key: 'value' }, statusLabel),
                  ]),
                  h('button', {
                    key: 'refresh',
                    type: 'button',
                    onClick: loadHealth,
                    disabled: health.loading,
                    style: {
                      padding: '4px 10px',
                      borderRadius: 7,
                      border: '1px solid var(--dsw-alias-border-l2, #475569)',
                      background: 'transparent',
                      color: 'inherit',
                      cursor: health.loading ? 'default' : 'pointer',
                      font: 'inherit',
                    },
                  }, health.loading ? t('loading') : t('refresh')),
                ]),
                level === 'warn' && issues.length > 0
                  ? h('div', {
                      key: 'issues',
                      style: { display: 'grid', gap: 4, color: '#eab308', fontSize: 12 },
                    }, issues.map((code) => h('div', { key: code }, `• ${issueLabel(code)}`)))
                  : null,
                health.loading
                  ? h('div', { key: 'loading', style: hintStyle }, t('loading'))
                  : health.connected
                    ? h('div', { key: 'metrics', style: { display: 'grid', gap: 6 } }, [
                        h(Metric, {
                          key: 'episodes',
                          label: t('episodes'),
                          value: `${health.episodes?.active ?? 0}/${health.episodes?.total ?? 0}`,
                        }),
                        h(Metric, {
                          key: 'cold',
                          label: t('coldArchive'),
                          value: `${health.episodes?.cold ?? 0}/${health.episodes?.archived ?? 0}`,
                        }),
                        h(Metric, {
                          key: 'inbox',
                          label: t('pendingInbox'),
                          value: health.inbox?.pending ?? 0,
                        }),
                        h(Metric, { key: 'persons', label: t('persons'), value: health.persons ?? 0 }),
                        h(Metric, {
                          key: 'workspaces',
                          label: t('workspaces'),
                          value: health.workspaces ?? 0,
                        }),
                        h(Metric, {
                          key: 'digests',
                          label: t('digests'),
                          value: health.digests ?? 0,
                        }),
                        h(Metric, {
                          key: 'vector',
                          label: t('vectorIndex'),
                          value: `${health.embeddings?.count ?? 0}（${health.embeddings?.models?.join(',') || '-'}）`,
                        }),
                        h(Metric, {
                          key: 'batch',
                          label: t('lastBatch'),
                          value: health.lastBatch
                            ? `${health.lastBatch.status} ${new Date(
                                health.lastBatch.finishedAt ?? health.lastBatch.startedAt,
                              ).toLocaleString()}`
                            : t('never'),
                        }),
                        h(Metric, {
                          key: 'digest',
                          label: t('lastDigest'),
                          value: health.lastDigest
                            ? `${health.lastDigest.day} ${health.lastDigest.workspaceKey || 'global'}`
                            : t('never'),
                        }),
                      ])
                    : h('div', {
                        key: 'error',
                        style: { ...hintStyle, color: 'var(--dsw-alias-text-danger, #f87171)' },
                      }, `${t('disconnected')}: ${health.error ?? ''}`),
              ]),
              h('section', {
                key: 'schedule',
                style: {
                  display: 'grid',
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid var(--dsw-alias-border-l2, #334155)',
                  background: 'var(--dsw-alias-bg-l2, rgba(15, 23, 42, 0.35))',
                },
              }, [
                h('div', {
                  key: 'header',
                  style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
                }, [
                  h('strong', { key: 'title' }, t('scheduleTitle')),
                  h('span', { key: 'next', style: hintStyle }, `${t('nextRun')}: ${
                    coreConfig?.scheduler?.nextRunAt
                      ? new Date(coreConfig.scheduler.nextRunAt).toLocaleString()
                      : coreConfig?.schedule?.enabled === false
                        ? t('scheduleDisabled')
                        : t('never')
                  }`),
                ]),
                !configDraft
                  ? h('div', { key: 'loading', style: hintStyle }, t('loading'))
                  : h('div', { key: 'fields', style: { display: 'grid', gap: 10 } }, [
                      h(ToggleRow, {
                        key: 'enabled',
                        label: t('scheduleEnabled'),
                        help: t('helpScheduleEnabled'),
                        checked: configDraft.scheduleEnabled !== false,
                        onChange: (value) => setConfig('scheduleEnabled', value),
                      }),
                      h(Row, { key: 'at', label: t('scheduleAt'), help: t('helpScheduleAt') }, h('input', {
                        type: 'time',
                        style: inputStyle,
                        value: configDraft.scheduleAt ?? '03:00',
                        onChange: (event) => setConfig('scheduleAt', event.target.value),
                      })),
                      h(ToggleRow, {
                        key: 'catchUp',
                        label: t('catchUp'),
                        help: t('helpCatchUp'),
                        checked: configDraft.catchUp !== false,
                        onChange: (value) => setConfig('catchUp', value),
                      }),
                      h(Row, { key: 'gap', label: t('gapMinutes'), help: t('helpGap') }, h('input', {
                        type: 'number',
                        min: 1,
                        max: 1440,
                        step: 1,
                        style: inputStyle,
                        value: configDraft.gapMinutes ?? 30,
                        onChange: (event) => setConfig('gapMinutes', Number(event.target.value)),
                      })),
                      h(Row, { key: 'maxMessages', label: t('maxMessagesPerEpisode'), help: t('helpMaxMessages') }, h('input', {
                        type: 'number',
                        min: 1,
                        max: 200,
                        step: 1,
                        style: inputStyle,
                        value: configDraft.maxMessagesPerEpisode ?? 12,
                        onChange: (event) => setConfig('maxMessagesPerEpisode', Number(event.target.value)),
                      })),
                      h(Row, { key: 'budget', label: t('budgetTokens'), help: t('helpBudget') }, h('input', {
                        type: 'number',
                        min: 1,
                        max: 20000,
                        step: 1,
                        style: inputStyle,
                        value: configDraft.budgetTokens ?? 2500,
                        onChange: (event) => setConfig('budgetTokens', Number(event.target.value)),
                      })),
                      h(Row, { key: 'maxEpisodes', label: t('maxEpisodes'), help: t('helpMaxEpisodes') }, h('input', {
                        type: 'number',
                        min: 1,
                        max: 20,
                        step: 1,
                        style: inputStyle,
                        value: configDraft.maxEpisodes ?? 3,
                        onChange: (event) => setConfig('maxEpisodes', Number(event.target.value)),
                      })),
                      h('div', { key: 'actions', style: { display: 'flex', gap: 12, alignItems: 'center' } }, [
                        h('button', {
                          key: 'save',
                          type: 'button',
                          disabled: configBusy,
                          onClick: saveSchedule,
                          style: {
                            padding: '8px 16px',
                            borderRadius: 8,
                            border: '1px solid var(--dsw-alias-border-l2, #475569)',
                            background: 'var(--dsw-alias-bg-l2, #1e293b)',
                            color: 'var(--dsw-alias-text-l1, inherit)',
                            cursor: configBusy ? 'default' : 'pointer',
                            font: 'inherit',
                          },
                        }, configBusy ? t('saving') : t('saveSchedule')),
                        configMessage ? h('span', { key: 'message', style: hintStyle }, configMessage) : null,
                      ]),
                    ]),
              ]),
              h('section', {
                key: 'retention',
                style: {
                  display: 'grid',
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid var(--dsw-alias-border-l2, #334155)',
                  background: 'var(--dsw-alias-bg-l2, rgba(15, 23, 42, 0.35))',
                },
              }, [
                h('strong', { key: 'title' }, t('retentionTitle')),
                !configDraft
                  ? h('div', { key: 'loading', style: hintStyle }, t('loading'))
                  : h('div', { key: 'fields', style: { display: 'grid', gap: 10 } }, [
                      h(Row, { key: 'hotDays', label: t('hotDays'), help: t('helpHotDays') }, h('input', {
                        type: 'number',
                        min: 1,
                        max: 3650,
                        step: 1,
                        style: inputStyle,
                        value: configDraft.hotDays ?? 90,
                        onChange: (event) => setConfig('hotDays', Number(event.target.value)),
                      })),
                      h(Row, { key: 'archiveDays', label: t('archiveAfterDays'), help: t('helpArchiveDays') }, h('input', {
                        type: 'number',
                        min: 0,
                        max: 36500,
                        step: 1,
                        style: inputStyle,
                        value: configDraft.archiveDays ?? 0,
                        onChange: (event) => setConfig('archiveDays', Number(event.target.value)),
                      })),
                      h('div', { key: 'hint', style: hintStyle }, t('retentionHint')),
                      h('div', { key: 'actions', style: { display: 'flex', gap: 12, alignItems: 'center' } }, [
                        h('button', {
                          key: 'save',
                          type: 'button',
                          disabled: configBusy,
                          onClick: saveRetention,
                          style: {
                            padding: '8px 16px',
                            borderRadius: 8,
                            border: '1px solid var(--dsw-alias-border-l2, #475569)',
                            background: 'var(--dsw-alias-bg-l2, #1e293b)',
                            color: 'var(--dsw-alias-text-l1, inherit)',
                            cursor: configBusy ? 'default' : 'pointer',
                            font: 'inherit',
                          },
                        }, configBusy ? t('saving') : t('saveRetention')),
                        retentionMessage ? h('span', { key: 'message', style: hintStyle }, retentionMessage) : null,
                      ]),
                    ]),
              ]),
              h('section', {
                key: 'maintenance',
                style: {
                  display: 'grid',
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid var(--dsw-alias-border-l2, #334155)',
                  background: 'var(--dsw-alias-bg-l2, rgba(15, 23, 42, 0.35))',
                },
              }, [
                h('div', {
                  key: 'title',
                  style: { display: 'flex', alignItems: 'center', gap: 6 },
                }, [
                  h('strong', { key: 'text' }, t('maintenanceTitle')),
                  h(Help, { key: 'help', text: t('helpMaintenance') }),
                ]),
                h('div', { key: 'backup', style: { display: 'grid', gap: 8 } }, [
                  h('div', {
                    key: 'actions',
                    style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
                  }, [
                    h('button', {
                      key: 'export',
                      type: 'button',
                      disabled: backupBusy,
                      onClick: startBackup,
                      style: {
                        padding: '8px 16px',
                        borderRadius: 8,
                        border: '1px solid var(--dsw-alias-border-l2, #475569)',
                        background: 'var(--dsw-alias-bg-l2, #1e293b)',
                        color: 'var(--dsw-alias-text-l1, inherit)',
                        cursor: backupBusy ? 'default' : 'pointer',
                        font: 'inherit',
                      },
                    }, backupBusy ? t('backupRunning') : t('backupNow')),
                    backupMessage ? h('span', {
                      key: 'message',
                      style: { ...hintStyle, wordBreak: 'break-all' },
                    }, backupMessage) : null,
                  ]),
                  h('strong', { key: 'listTitle', style: { fontSize: 13 } }, t('latestBackups')),
                  backups.length
                    ? h('div', { key: 'list', style: { display: 'grid', gap: 4 } }, backups.map((item, index) => h('div', {
                        key: item.name ?? index,
                        title: item.dir,
                        style: { ...hintStyle, wordBreak: 'break-all' },
                      }, [
                        h('span', { key: 'time' }, new Date(item.exportedAt).toLocaleString()),
                        h('span', { key: 'counts' }, ` · E${item.counts?.episode ?? 0} / V${item.counts?.episode_embedding ?? 0}`),
                        h('span', { key: 'size' }, ` · ${Math.max(1, Math.round((item.bytes ?? 0) / 1024))}KB`),
                      ])))
                    : h('span', { style: hintStyle }, t('noBackups')),
                  h('div', {
                    key: 'import',
                    style: {
                      display: 'grid',
                      gap: 6,
                      marginTop: 4,
                      paddingTop: 8,
                      borderTop: '1px solid var(--dsw-alias-border-l2, #334155)',
                    },
                  }, [
                    h('div', {
                      key: 'title',
                      style: { display: 'flex', alignItems: 'center', gap: 6 },
                    }, [
                      h('strong', { key: 'text', style: { fontSize: 13 } }, t('importTitle')),
                      h(Help, { key: 'help', text: t('helpImport') }),
                    ]),
                    h('span', { key: 'hint', style: hintStyle }, t('importHint')),
                    h('input', {
                      key: 'files',
                      ref: fileInputRef,
                      type: 'file',
                      multiple: true,
                      accept: '.json,.jsonl',
                      disabled: importBusy,
                      onChange: handleImport,
                      style: { display: 'none' },
                    }),
                    h('button', {
                      key: 'choose',
                      type: 'button',
                      disabled: importBusy,
                      onClick: () => fileInputRef.current?.click(),
                      style: {
                        justifySelf: 'start',
                        padding: '8px 16px',
                        borderRadius: 8,
                        border: '1px solid var(--dsw-alias-border-l2, #475569)',
                        background: 'var(--dsw-alias-bg-l2, #1e293b)',
                        color: 'var(--dsw-alias-text-l1, inherit)',
                        cursor: importBusy ? 'default' : 'pointer',
                        font: 'inherit',
                      },
                    }, importBusy ? t('importRunning') : t('importChoose')),
                    importBusy ? h('span', { key: 'busy', style: hintStyle }, t('importRunning')) : null,
                    importMessage ? h('span', {
                      key: 'message',
                      style: { ...hintStyle, color: 'var(--dsw-alias-text-danger, #f87171)', wordBreak: 'break-all' },
                    }, importMessage) : null,
                    importResult ? h('div', {
                      key: 'result',
                      style: { ...hintStyle, display: 'grid', gap: 2, wordBreak: 'break-all' },
                    }, [
                      h('span', { key: 'done' }, `${t('importDone')}: ${importResult.target ?? ''}`),
                      h('span', { key: 'counts' }, `E${importResult.counts?.episode ?? 0} / V${importResult.counts?.episode_embedding ?? 0}`),
                      h('span', { key: 'swap' }, t('importSwitchHint')),
                      h('div', {
                        key: 'actions',
                        style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 4 },
                      }, [
                        h('button', {
                          key: 'switch',
                          type: 'button',
                          disabled: switchBusy,
                          onClick: handleSwitch,
                          style: {
                            padding: '8px 16px',
                            borderRadius: 8,
                            border: '1px solid var(--dsw-alias-border-l2, #475569)',
                            background: 'var(--dsw-alias-bg-l2, #1e293b)',
                            color: 'var(--dsw-alias-text-l1, inherit)',
                            cursor: switchBusy ? 'default' : 'pointer',
                            font: 'inherit',
                          },
                        }, switchBusy ? t('switchRunning') : t('switchNow')),
                        switchMessage ? h('span', { key: 'message', style: hintStyle }, switchMessage) : null,
                      ]),
                    ]) : null,
                  ]),
                ]),
                h('hr', {
                  key: 'sep',
                  style: {
                    width: '100%',
                    border: 0,
                    borderTop: '1px solid var(--dsw-alias-border-l2, #334155)',
                    margin: 0,
                  },
                }),
                h('div', { key: 'rebuild', style: { display: 'grid', gap: 8 } }, [
                  h('div', {
                    key: 'title',
                    style: { display: 'flex', alignItems: 'center', gap: 6 },
                  }, [
                    h('strong', { key: 'text' }, t('rebuildTitle')),
                    h(Help, { key: 'help', text: t('helpRebuild') }),
                  ]),
                  rebuild?.plan
                    ? h('div', { key: 'plan', style: { ...hintStyle, display: 'grid', gap: 2 } }, [
                        h('span', { key: 'current' }, `${t('currentVector')}: ${rebuild.plan.current?.model ?? '-'} / ${rebuild.plan.current?.dim ?? '-'}d`),
                        h('span', { key: 'counts' }, `${t('missingVectors')}: ${rebuild.plan.missing ?? 0} · ${t('staleVectors')}: ${rebuild.plan.stale ?? 0} · ${rebuild.plan.totalEpisodes ?? 0} total`),
                      ])
                    : h('span', { style: hintStyle }, t('loading')),
                  rebuild?.plan?.available === false
                    ? h('span', { style: { ...hintStyle, color: 'var(--dsw-alias-text-danger, #f87171)' } }, t('modelUnavailable'))
                    : null,
                  h('div', {
                    key: 'actions',
                    style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
                  }, [
                    h('button', {
                      key: 'rebuild',
                      type: 'button',
                      disabled: rebuild?.status === 'running'
                        || rebuild?.plan?.available === false
                        || (rebuild?.plan?.needsRebuild ?? 0) === 0,
                      onClick: startRebuild,
                      style: {
                        padding: '8px 16px',
                        borderRadius: 8,
                        border: '1px solid var(--dsw-alias-border-l2, #475569)',
                        background: 'var(--dsw-alias-bg-l2, #1e293b)',
                        color: 'var(--dsw-alias-text-l1, inherit)',
                        cursor: rebuild?.status === 'running' ? 'default' : 'pointer',
                        opacity: (rebuild?.plan?.needsRebuild ?? 0) === 0 ? 0.55 : 1,
                        font: 'inherit',
                      },
                    }, rebuild?.status === 'running' ? t('rebuildRunning') : t('rebuildNow')),
                    rebuildMessage ? h('span', {
                      key: 'message',
                      style: { ...hintStyle, wordBreak: 'break-all' },
                    }, rebuildMessage) : null,
                  ]),
                  rebuild?.plan && rebuild.plan.available !== false && (rebuild.plan.needsRebuild ?? 0) === 0
                    ? h('span', { style: hintStyle }, t('rebuildNone'))
                    : null,
                  rebuild?.status === 'running'
                    ? h('span', { style: hintStyle }, `${rebuild.progress?.done ?? 0}/${rebuild.progress?.total ?? rebuild.plan?.needsRebuild ?? 0} · indexed ${rebuild.progress?.indexed ?? 0} · failed ${rebuild.progress?.failed ?? 0}`)
                    : null,
                  rebuild?.status === 'done'
                    ? h('span', { style: hintStyle }, `${t('rebuildDone')} · indexed ${rebuild.result?.indexed ?? 0} · removed ${rebuild.result?.removedStale ?? 0}`)
                    : null,
                  rebuild?.status === 'failed'
                    ? h('span', { style: { ...hintStyle, color: 'var(--dsw-alias-text-danger, #f87171)' } }, `${t('rebuildFailed')}: ${rebuild.error ?? ''}`)
                    : null,
                ]),
              ]),
              h(Row, {
                key: 'baseUrl',
                label: t('baseUrl'),
                help: t('helpBaseUrl'),
              }, h('input', {
                style: inputStyle,
                value: draft.baseUrl ?? '',
                onChange: (event) => set('baseUrl', event.target.value),
                placeholder: 'http://127.0.0.1:7801',
              })),
              h(Row, {
                key: 'tokenRef',
                label: t('tokenRef'),
                hint: t('tokenHint'),
                help: t('helpTokenRef'),
              }, h('input', {
                style: inputStyle,
                value: draft.tokenRef ?? '',
                onChange: (event) => set('tokenRef', event.target.value),
                placeholder: 'MEMORY_CORE_TOKEN',
              })),
              h(ToggleRow, {
                key: 'capture',
                label: t('capture'),
                help: t('helpCapture'),
                checked: draft.capture !== false,
                onChange: (value) => set('capture', value),
              }),
              h(ToggleRow, {
                key: 'inject',
                label: t('injectSnapshot'),
                help: t('helpInject'),
                checked: draft.injectSnapshot !== false,
                onChange: (value) => set('injectSnapshot', value),
              }),
              h(Row, {
                key: 'timeout',
                label: t('timeoutMs'),
                help: t('helpTimeout'),
              }, h('input', {
                type: 'number',
                min: 100,
                max: 60000,
                step: 1,
                style: inputStyle,
                value: draft.timeoutMs ?? 2000,
                onChange: (event) => set('timeoutMs', Number(event.target.value)),
              })),
              h('div', { key: 'actions', style: { display: 'flex', gap: 12, alignItems: 'center' } }, [
                h('button', {
                  key: 'save',
                  type: 'button',
                  disabled: busy || snapshot.writable === false,
                  onClick: save,
                  style: {
                    padding: '8px 16px',
                    borderRadius: 8,
                    border: '1px solid var(--dsw-alias-border-l2, #475569)',
                    background: 'var(--dsw-alias-bg-l2, #1e293b)',
                    color: 'var(--dsw-alias-text-l1, inherit)',
                    cursor: busy ? 'default' : 'pointer',
                    font: 'inherit',
                  },
                }, busy ? t('saving') : t('save')),
                message ? h('span', { key: 'message', style: hintStyle }, message) : null,
              ]),
            ],
          )
        }

        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'memory-core',
              order: 20,
              label: () => t('nav'),
              locale: 'memoryCore',
            },
            Section,
          ),
        )
      },
    }
  },
})
