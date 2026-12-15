// Supported languages. Simplified Chinese is intentionally NOT supported:
// zh-CN / zh-SG / zh-Hans requests fall back to English.
export const LANGS: Record<string, { name: string; dir: 'ltr' | 'rtl' }> = {
  en: { name: 'English', dir: 'ltr' },
  'zh-TW': { name: '正體中文', dir: 'ltr' },
  ja: { name: '日本語', dir: 'ltr' },
  ko: { name: '한국어', dir: 'ltr' },
  es: { name: 'Español', dir: 'ltr' },
  fr: { name: 'Français', dir: 'ltr' },
  de: { name: 'Deutsch', dir: 'ltr' },
  fa: { name: 'فارسی', dir: 'rtl' },
};

type Dict = Record<string, string>;

const en: Dict = {
  'status.0': 'Down', 'status.1': 'Operational', 'status.2': 'Pending', 'status.3': 'Maintenance', 'status.4': 'Degraded',
  'overall.ok': 'All systems operational', 'overall.partial': 'Partial outage', 'overall.major': 'Major outage',
  'overall.degraded': 'Degraded performance', 'overall.maint': 'Under maintenance', 'overall.empty': 'Nothing to show yet',
  uptime: 'Uptime', latency: 'Latency', today: 'Today', updated: 'Updated {t}', incidents: 'Incidents',
  no_incidents: 'No incidents in the last {n} days', resolved: 'Resolved', ongoing: 'Ongoing',
  maint_title: 'Scheduled maintenance', maint_until: 'Until {t}', maint_upcoming: 'Upcoming maintenance',
  page_maint: "We're performing scheduled maintenance and will be back shortly.",
  online: 'Online', offline: 'Offline', cpu: 'CPU', mem: 'Memory', disk: 'Disk', load: 'Load', net: 'Network',
  host_uptime: 'Host uptime', compare: 'Compare', select_compare: 'Pick machines to compare side by side',
  models: 'Models', ttft: 'First token', powered: 'Powered by Vigil', language: 'Language', via: 'via {name}',
  history: '{n}-day history', 'nav.monitors': 'Status', 'nav.servers': 'Servers', 'nav.ai': 'AI Models',
  no_data: 'No data', last_check: 'Last check', cert: 'Certificate', domain: 'Domain', days: '{n}d', rx: 'In', tx: 'Out',
  days_ago: '{n} days ago',
  'n.down': '🔴 {name} is DOWN', 'n.up': '🟢 {name} is back UP', 'n.degraded': '🟡 {name} is degraded',
  'n.cert': '🔐 The certificate for {name} expires in {n} days', 'n.domain': '🌐 The domain for {name} expires in {n} days',
  'n.agent_offline': '🔴 Machine {name} is offline', 'n.agent_online': '🟢 Machine {name} is back online',
  'n.threshold': '⚠️ {name}: {metric} at {value}% (limit {limit}%)', 'n.threshold_ok': '✅ {name}: {metric} back to normal ({value}%)',
  'n.sub_change': '🔔 {name}: {component} is now {status}', 'n.reason': 'Reason', 'n.duration': 'Duration: {d}',
  'n.test': '✅ Test notification from Vigil', 'n.maint_start': '🛠 Maintenance started: {name}', 'n.maint_end': '✅ Maintenance finished: {name}',
  'a.login': 'Sign in', 'a.password': 'Password', 'a.logout': 'Sign out', 'a.dashboard': 'Dashboard', 'a.monitors': 'Monitors',
  'a.ai': 'AI models', 'a.ai_channels': 'AI channels', 'a.agents': 'Machines', 'a.probers': 'Probers', 'a.subs': 'Subscriptions',
  'a.repos': 'Repositories', 'a.pages': 'Pages', 'a.themes': 'Themes', 'a.maint': 'Maintenance', 'a.channels': 'Notification channels',
  'a.rules': 'Routing rules', 'a.incidents': 'Incidents', 'a.groups': 'Groups', 'a.settings': 'Settings', 'a.add': 'Add',
  'a.edit': 'Edit', 'a.delete': 'Delete', 'a.save': 'Save', 'a.cancel': 'Cancel', 'a.confirm_delete': 'Delete this item?',
  'a.test': 'Test', 'a.import': 'Import models', 'a.install': 'Install', 'a.token': 'Copy this token now. It will not be shown again.',
  'a.run_now': 'Check now', 'a.status': 'Status', 'a.actions': 'Actions', 'a.saved': 'Saved', 'a.error': 'Error',
  'a.usage': 'Estimated D1 usage today', 'a.reads': 'Rows read', 'a.writes': 'Rows written', 'a.browse': 'Browse templates',
  'a.wrong_password': 'Wrong password', 'a.install_cmd': 'Install command', 'a.select': 'Select', 'a.none': 'Nothing here yet',
  'f.name': 'Name', 'f.type': 'Type', 'f.target': 'Target', 'f.interval_s': 'Interval (s)', 'f.timeout_ms': 'Timeout (ms)',
  'f.retries': 'Failures before down', 'f.runner': 'Runs on', 'f.config': 'Options (JSON)', 'f.group_id': 'Group', 'f.public': 'Public',
  'f.enabled': 'Enabled', 'f.channels': 'Notify channels', 'f.tags': 'Tags', 'f.sort': 'Order', 'f.protocol': 'Protocol',
  'f.base_url': 'Base URL', 'f.api_key': 'API key', 'f.headers': 'Extra headers (JSON)', 'f.params': 'Request params (JSON)',
  'f.kind': 'Kind', 'f.url': 'URL', 'f.descriptor': 'Descriptor (JSON)', 'f.page': 'Page', 'f.include': 'Only components',
  'f.path': 'Path', 'f.domain': 'Custom domain', 'f.title': 'Title', 'f.description': 'Description', 'f.theme': 'Theme',
  'f.options': 'Options (JSON)', 'f.body': 'Details', 'f.starts_at': 'Starts', 'f.ends_at': 'Ends', 'f.pages': 'Pages',
  'f.monitors': 'Monitors', 'f.repeat_s': 'Repeat', 'f.lang': 'Message language', 'f.events': 'Events', 'f.match': 'Match',
  'f.report_s': 'Report every (s)', 'f.sample_s': 'Sample every (s)', 'f.thresholds': 'Alert thresholds (JSON)',
  'f.severity': 'Severity', 'f.started_at': 'Started', 'f.resolved_at': 'Resolved',
};

const zhTW: Dict = {
  'status.0': '中斷', 'status.1': '正常', 'status.2': '等待中', 'status.3': '維護中', 'status.4': '效能降低',
  'overall.ok': '所有系統運作正常', 'overall.partial': '部分服務中斷', 'overall.major': '重大服務中斷',
  'overall.degraded': '部分服務效能降低', 'overall.maint': '維護中', 'overall.empty': '目前還沒有可顯示的項目',
  uptime: '可用率', latency: '延遲', today: '今天', updated: '更新於 {t}', incidents: '事件',
  no_incidents: '最近 {n} 天沒有事件', resolved: '已解決', ongoing: '進行中',
  maint_title: '排定維護', maint_until: '至 {t}', maint_upcoming: '即將進行的維護',
  page_maint: '我們正在進行排定維護，很快就會恢復。',
  online: '線上', offline: '離線', cpu: 'CPU', mem: '記憶體', disk: '磁碟', load: '負載', net: '網路',
  host_uptime: '開機時間', compare: '比較', select_compare: '選擇要並排比較的機器',
  models: '模型', ttft: '首字延遲', powered: '由 Vigil 提供', language: '語言', via: '來自 {name}',
  history: '{n} 天紀錄', 'nav.monitors': '服務狀態', 'nav.servers': '伺服器', 'nav.ai': 'AI 模型',
  no_data: '沒有資料', last_check: '上次檢查', cert: '憑證', domain: '網域', days: '{n} 天', rx: '下行', tx: '上行',
  days_ago: '{n} 天前',
  'n.down': '🔴 {name} 中斷了', 'n.up': '🟢 {name} 已恢復', 'n.degraded': '🟡 {name} 效能降低',
  'n.cert': '🔐 {name} 的憑證將在 {n} 天後到期', 'n.domain': '🌐 {name} 的網域將在 {n} 天後到期',
  'n.agent_offline': '🔴 機器 {name} 離線', 'n.agent_online': '🟢 機器 {name} 已恢復上線',
  'n.threshold': '⚠️ {name}：{metric} 達 {value}%（上限 {limit}%）', 'n.threshold_ok': '✅ {name}：{metric} 已恢復正常（{value}%）',
  'n.sub_change': '🔔 {name}：{component} 目前為「{status}」', 'n.reason': '原因', 'n.duration': '持續 {d}',
  'n.test': '✅ 這是 Vigil 的測試通知', 'n.maint_start': '🛠 維護開始：{name}', 'n.maint_end': '✅ 維護結束：{name}',
  'a.login': '登入', 'a.password': '密碼', 'a.logout': '登出', 'a.dashboard': '總覽', 'a.monitors': '監控項目',
  'a.ai': 'AI 模型', 'a.ai_channels': 'AI 渠道', 'a.agents': '機器', 'a.probers': '探針', 'a.subs': '訂閱',
  'a.repos': '訂閱倉庫', 'a.pages': '頁面', 'a.themes': '主題', 'a.maint': '維護時段', 'a.channels': '通知渠道',
  'a.rules': '路由規則', 'a.incidents': '事件', 'a.groups': '分組', 'a.settings': '設定', 'a.add': '新增',
  'a.edit': '編輯', 'a.delete': '刪除', 'a.save': '儲存', 'a.cancel': '取消', 'a.confirm_delete': '確定要刪除嗎？',
  'a.test': '測試', 'a.import': '匯入模型', 'a.install': '安裝', 'a.token': '請立即複製這個權杖，之後不會再顯示。',
  'a.run_now': '立即檢查', 'a.status': '狀態', 'a.actions': '操作', 'a.saved': '已儲存', 'a.error': '錯誤',
  'a.usage': '今日 D1 用量估計', 'a.reads': '讀取列數', 'a.writes': '寫入列數', 'a.browse': '瀏覽範本',
  'a.wrong_password': '密碼錯誤', 'a.install_cmd': '安裝指令', 'a.select': '選擇', 'a.none': '目前沒有項目',
  'f.name': '名稱', 'f.type': '類型', 'f.target': '目標', 'f.interval_s': '間隔（秒）', 'f.timeout_ms': '逾時（毫秒）',
  'f.retries': '連續失敗幾次算中斷', 'f.runner': '執行位置', 'f.config': '選項（JSON）', 'f.group_id': '分組', 'f.public': '公開',
  'f.enabled': '啟用', 'f.channels': '通知渠道', 'f.tags': '標籤', 'f.sort': '排序', 'f.protocol': '協定',
  'f.base_url': 'Base URL', 'f.api_key': 'API 金鑰', 'f.headers': '額外標頭（JSON）', 'f.params': '請求參數（JSON）',
  'f.kind': '格式', 'f.url': '網址', 'f.descriptor': '描述檔（JSON）', 'f.page': '頁面', 'f.include': '只納入這些元件',
  'f.path': '路徑', 'f.domain': '自訂網域', 'f.title': '標題', 'f.description': '說明', 'f.theme': '主題',
  'f.options': '選項（JSON）', 'f.body': '內容', 'f.starts_at': '開始', 'f.ends_at': '結束', 'f.pages': '頁面',
  'f.monitors': '監控項目', 'f.repeat_s': '重複', 'f.lang': '通知語言', 'f.events': '事件', 'f.match': '比對條件',
  'f.report_s': '回報間隔（秒）', 'f.sample_s': '取樣間隔（秒）', 'f.thresholds': '警報門檻（JSON）',
  'f.severity': '嚴重程度', 'f.started_at': '開始時間', 'f.resolved_at': '解決時間',
};

const ja: Dict = {
  'status.0': '停止', 'status.1': '正常', 'status.2': '確認中', 'status.3': 'メンテナンス中', 'status.4': '低下',
  'overall.ok': 'すべてのシステムが正常に稼働中', 'overall.partial': '一部で障害発生中', 'overall.major': '大規模な障害発生中',
  'overall.degraded': 'パフォーマンス低下', 'overall.maint': 'メンテナンス中', 'overall.empty': '表示する項目はまだありません',
  uptime: '稼働率', latency: '応答時間', today: '今日', updated: '{t} 更新', incidents: 'インシデント',
  no_incidents: '過去 {n} 日間インシデントはありません', resolved: '解決済み', ongoing: '対応中',
  maint_title: '計画メンテナンス', maint_until: '{t} まで', maint_upcoming: '予定されているメンテナンス',
  page_maint: '現在、計画メンテナンスを実施しています。まもなく再開します。',
  online: 'オンライン', offline: 'オフライン', cpu: 'CPU', mem: 'メモリ', disk: 'ディスク', load: '負荷', net: 'ネットワーク',
  host_uptime: '起動時間', compare: '比較', select_compare: '並べて比較するマシンを選択',
  models: 'モデル', ttft: '初回トークン', powered: 'Powered by Vigil', language: '言語', via: '{name} より',
  history: '{n} 日間の履歴', 'nav.monitors': 'ステータス', 'nav.servers': 'サーバー', 'nav.ai': 'AI モデル',
  no_data: 'データなし', last_check: '最終確認', cert: '証明書', domain: 'ドメイン', days: '{n}日', rx: '受信', tx: '送信',
  days_ago: '{n} 日前',
  'n.down': '🔴 {name} が停止しました', 'n.up': '🟢 {name} が復旧しました', 'n.degraded': '🟡 {name} のパフォーマンスが低下しています',
  'n.cert': '🔐 {name} の証明書はあと {n} 日で期限切れです', 'n.domain': '🌐 {name} のドメインはあと {n} 日で期限切れです',
  'n.agent_offline': '🔴 マシン {name} がオフラインです', 'n.agent_online': '🟢 マシン {name} がオンラインに戻りました',
  'n.threshold': '⚠️ {name}: {metric} が {value}%（上限 {limit}%）', 'n.threshold_ok': '✅ {name}: {metric} が正常に戻りました（{value}%）',
  'n.sub_change': '🔔 {name}: {component} は現在「{status}」です', 'n.reason': '理由', 'n.duration': '継続時間: {d}',
  'n.test': '✅ Vigil からのテスト通知です', 'n.maint_start': '🛠 メンテナンス開始: {name}', 'n.maint_end': '✅ メンテナンス終了: {name}',
  'a.login': 'ログイン', 'a.password': 'パスワード', 'a.logout': 'ログアウト', 'a.dashboard': 'ダッシュボード', 'a.monitors': 'モニター',
  'a.ai': 'AI モデル', 'a.ai_channels': 'AI チャネル', 'a.agents': 'マシン', 'a.probers': 'プローバー', 'a.subs': '購読',
  'a.repos': 'リポジトリ', 'a.pages': 'ページ', 'a.themes': 'テーマ', 'a.maint': 'メンテナンス', 'a.channels': '通知チャネル',
  'a.rules': 'ルーティング', 'a.incidents': 'インシデント', 'a.groups': 'グループ', 'a.settings': '設定', 'a.add': '追加',
  'a.edit': '編集', 'a.delete': '削除', 'a.save': '保存', 'a.cancel': 'キャンセル', 'a.confirm_delete': '削除しますか？',
  'a.test': 'テスト', 'a.import': 'モデルを取り込む', 'a.install': 'インストール', 'a.token': 'このトークンは今だけ表示されます。今すぐコピーしてください。',
  'a.run_now': '今すぐ確認', 'a.status': '状態', 'a.actions': '操作', 'a.saved': '保存しました', 'a.error': 'エラー',
  'a.usage': '本日の D1 使用量（推定）', 'a.reads': '読み取り行数', 'a.writes': '書き込み行数', 'a.browse': 'テンプレートを見る',
  'a.wrong_password': 'パスワードが違います', 'a.install_cmd': 'インストールコマンド', 'a.select': '選択', 'a.none': 'まだありません',
  'f.name': '名前', 'f.type': '種類', 'f.target': '対象', 'f.interval_s': '間隔（秒）', 'f.timeout_ms': 'タイムアウト（ms）',
  'f.retries': '停止と判定する失敗回数', 'f.runner': '実行場所', 'f.config': 'オプション（JSON）', 'f.group_id': 'グループ', 'f.public': '公開',
  'f.enabled': '有効', 'f.channels': '通知チャネル', 'f.tags': 'タグ', 'f.sort': '並び順', 'f.protocol': 'プロトコル',
  'f.api_key': 'API キー', 'f.url': 'URL', 'f.page': 'ページ', 'f.title': 'タイトル', 'f.description': '説明', 'f.theme': 'テーマ',
  'f.starts_at': '開始', 'f.ends_at': '終了', 'f.lang': '通知の言語', 'f.events': 'イベント',
};

const ko: Dict = {
  'status.0': '중단', 'status.1': '정상', 'status.2': '대기 중', 'status.3': '점검 중', 'status.4': '성능 저하',
  'overall.ok': '모든 시스템 정상 운영 중', 'overall.partial': '일부 서비스 중단', 'overall.major': '대규모 서비스 중단',
  'overall.degraded': '성능 저하', 'overall.maint': '점검 중', 'overall.empty': '아직 표시할 항목이 없습니다',
  uptime: '가동률', latency: '지연 시간', today: '오늘', updated: '{t} 업데이트', incidents: '장애',
  no_incidents: '최근 {n}일 동안 장애가 없습니다', resolved: '해결됨', ongoing: '진행 중',
  maint_title: '예정된 점검', maint_until: '{t}까지', maint_upcoming: '예정된 점검',
  page_maint: '예정된 점검을 진행하고 있습니다. 곧 돌아오겠습니다.',
  online: '온라인', offline: '오프라인', cpu: 'CPU', mem: '메모리', disk: '디스크', load: '부하', net: '네트워크',
  host_uptime: '가동 시간', compare: '비교', select_compare: '나란히 비교할 머신을 선택하세요',
  models: '모델', ttft: '첫 토큰', powered: 'Powered by Vigil', language: '언어', via: '{name} 제공',
  history: '{n}일 기록', 'nav.monitors': '상태', 'nav.servers': '서버', 'nav.ai': 'AI 모델',
  no_data: '데이터 없음', last_check: '마지막 확인', cert: '인증서', domain: '도메인', days: '{n}일', rx: '수신', tx: '송신',
  days_ago: '{n}일 전',
  'n.down': '🔴 {name} 중단', 'n.up': '🟢 {name} 복구됨', 'n.degraded': '🟡 {name} 성능 저하',
  'n.cert': '🔐 {name} 인증서가 {n}일 후 만료됩니다', 'n.domain': '🌐 {name} 도메인이 {n}일 후 만료됩니다',
  'n.agent_offline': '🔴 머신 {name} 오프라인', 'n.agent_online': '🟢 머신 {name} 다시 온라인',
  'n.threshold': '⚠️ {name}: {metric} {value}% (한도 {limit}%)', 'n.threshold_ok': '✅ {name}: {metric} 정상 복귀 ({value}%)',
  'n.sub_change': '🔔 {name}: {component} 현재 상태 {status}', 'n.reason': '원인', 'n.duration': '지속 시간: {d}',
  'n.test': '✅ Vigil 테스트 알림입니다', 'n.maint_start': '🛠 점검 시작: {name}', 'n.maint_end': '✅ 점검 종료: {name}',
  'a.login': '로그인', 'a.password': '비밀번호', 'a.logout': '로그아웃', 'a.dashboard': '대시보드', 'a.monitors': '모니터',
  'a.ai': 'AI 모델', 'a.ai_channels': 'AI 채널', 'a.agents': '머신', 'a.probers': '프로버', 'a.subs': '구독',
  'a.repos': '저장소', 'a.pages': '페이지', 'a.themes': '테마', 'a.maint': '점검', 'a.channels': '알림 채널',
  'a.rules': '라우팅 규칙', 'a.incidents': '장애', 'a.groups': '그룹', 'a.settings': '설정', 'a.add': '추가',
  'a.edit': '편집', 'a.delete': '삭제', 'a.save': '저장', 'a.cancel': '취소', 'a.confirm_delete': '삭제하시겠습니까?',
  'a.test': '테스트', 'a.import': '모델 가져오기', 'a.install': '설치', 'a.token': '이 토큰은 지금만 표시됩니다. 바로 복사하세요.',
  'a.run_now': '지금 확인', 'a.status': '상태', 'a.actions': '작업', 'a.saved': '저장됨', 'a.error': '오류',
  'a.usage': '오늘 D1 사용량(추정)', 'a.reads': '읽은 행', 'a.writes': '쓴 행', 'a.browse': '템플릿 보기',
  'a.wrong_password': '비밀번호가 틀렸습니다', 'a.install_cmd': '설치 명령', 'a.select': '선택', 'a.none': '아직 없습니다',
};

const es: Dict = {
  'status.0': 'Caído', 'status.1': 'Operativo', 'status.2': 'Pendiente', 'status.3': 'Mantenimiento', 'status.4': 'Degradado',
  'overall.ok': 'Todos los sistemas operativos', 'overall.partial': 'Interrupción parcial', 'overall.major': 'Interrupción grave',
  'overall.degraded': 'Rendimiento degradado', 'overall.maint': 'En mantenimiento', 'overall.empty': 'Aún no hay nada que mostrar',
  uptime: 'Disponibilidad', latency: 'Latencia', today: 'Hoy', updated: 'Actualizado {t}', incidents: 'Incidentes',
  no_incidents: 'Sin incidentes en los últimos {n} días', resolved: 'Resuelto', ongoing: 'En curso',
  maint_title: 'Mantenimiento programado', maint_until: 'Hasta {t}', maint_upcoming: 'Próximo mantenimiento',
  page_maint: 'Estamos realizando un mantenimiento programado. Volvemos enseguida.',
  online: 'En línea', offline: 'Desconectado', cpu: 'CPU', mem: 'Memoria', disk: 'Disco', load: 'Carga', net: 'Red',
  host_uptime: 'Tiempo encendido', compare: 'Comparar', select_compare: 'Elige máquinas para compararlas',
  models: 'Modelos', ttft: 'Primer token', powered: 'Con tecnología de Vigil', language: 'Idioma', via: 'vía {name}',
  history: 'Historial de {n} días', 'nav.monitors': 'Estado', 'nav.servers': 'Servidores', 'nav.ai': 'Modelos de IA',
  no_data: 'Sin datos', last_check: 'Última comprobación', cert: 'Certificado', domain: 'Dominio', days: '{n} d', rx: 'Entrada', tx: 'Salida',
  days_ago: 'hace {n} días',
  'n.down': '🔴 {name} está CAÍDO', 'n.up': '🟢 {name} vuelve a funcionar', 'n.degraded': '🟡 {name} está degradado',
  'n.cert': '🔐 El certificado de {name} caduca en {n} días', 'n.domain': '🌐 El dominio de {name} caduca en {n} días',
  'n.agent_offline': '🔴 La máquina {name} está desconectada', 'n.agent_online': '🟢 La máquina {name} vuelve a estar en línea',
  'n.threshold': '⚠️ {name}: {metric} al {value}% (límite {limit}%)', 'n.threshold_ok': '✅ {name}: {metric} vuelve a la normalidad ({value}%)',
  'n.sub_change': '🔔 {name}: {component} ahora está {status}', 'n.reason': 'Motivo', 'n.duration': 'Duración: {d}',
  'n.test': '✅ Notificación de prueba de Vigil', 'n.maint_start': '🛠 Mantenimiento iniciado: {name}', 'n.maint_end': '✅ Mantenimiento terminado: {name}',
  'a.login': 'Entrar', 'a.password': 'Contraseña', 'a.logout': 'Salir', 'a.dashboard': 'Panel', 'a.monitors': 'Monitores',
  'a.ai': 'Modelos de IA', 'a.ai_channels': 'Canales de IA', 'a.agents': 'Máquinas', 'a.probers': 'Sondas', 'a.subs': 'Suscripciones',
  'a.repos': 'Repositorios', 'a.pages': 'Páginas', 'a.themes': 'Temas', 'a.maint': 'Mantenimiento', 'a.channels': 'Canales de aviso',
  'a.rules': 'Reglas', 'a.incidents': 'Incidentes', 'a.groups': 'Grupos', 'a.settings': 'Ajustes', 'a.add': 'Añadir',
  'a.edit': 'Editar', 'a.delete': 'Eliminar', 'a.save': 'Guardar', 'a.cancel': 'Cancelar', 'a.confirm_delete': '¿Eliminar este elemento?',
  'a.test': 'Probar', 'a.import': 'Importar modelos', 'a.install': 'Instalar', 'a.token': 'Copia este token ahora. No se volverá a mostrar.',
  'a.run_now': 'Comprobar ahora', 'a.status': 'Estado', 'a.actions': 'Acciones', 'a.saved': 'Guardado', 'a.error': 'Error',
  'a.usage': 'Uso estimado de D1 hoy', 'a.reads': 'Filas leídas', 'a.writes': 'Filas escritas', 'a.browse': 'Ver plantillas',
  'a.wrong_password': 'Contraseña incorrecta', 'a.install_cmd': 'Comando de instalación', 'a.select': 'Elegir', 'a.none': 'Nada por aquí',
};

const fr: Dict = {
  'status.0': 'En panne', 'status.1': 'Opérationnel', 'status.2': 'En attente', 'status.3': 'Maintenance', 'status.4': 'Dégradé',
  'overall.ok': 'Tous les systèmes sont opérationnels', 'overall.partial': 'Panne partielle', 'overall.major': 'Panne majeure',
  'overall.degraded': 'Performances dégradées', 'overall.maint': 'En maintenance', 'overall.empty': 'Rien à afficher pour le moment',
  uptime: 'Disponibilité', latency: 'Latence', today: "Aujourd'hui", updated: 'Mis à jour {t}', incidents: 'Incidents',
  no_incidents: 'Aucun incident ces {n} derniers jours', resolved: 'Résolu', ongoing: 'En cours',
  maint_title: 'Maintenance planifiée', maint_until: "Jusqu'à {t}", maint_upcoming: 'Maintenance à venir',
  page_maint: 'Une maintenance planifiée est en cours. Nous revenons très vite.',
  online: 'En ligne', offline: 'Hors ligne', cpu: 'CPU', mem: 'Mémoire', disk: 'Disque', load: 'Charge', net: 'Réseau',
  host_uptime: 'Temps de fonctionnement', compare: 'Comparer', select_compare: 'Choisissez des machines à comparer',
  models: 'Modèles', ttft: 'Premier jeton', powered: 'Propulsé par Vigil', language: 'Langue', via: 'via {name}',
  history: 'Historique sur {n} jours', 'nav.monitors': 'État', 'nav.servers': 'Serveurs', 'nav.ai': "Modèles d'IA",
  no_data: 'Aucune donnée', last_check: 'Dernière vérification', cert: 'Certificat', domain: 'Domaine', days: '{n} j', rx: 'Entrant', tx: 'Sortant',
  days_ago: 'il y a {n} jours',
  'n.down': '🔴 {name} est EN PANNE', 'n.up': '🟢 {name} est rétabli', 'n.degraded': '🟡 {name} est dégradé',
  'n.cert': '🔐 Le certificat de {name} expire dans {n} jours', 'n.domain': '🌐 Le domaine de {name} expire dans {n} jours',
  'n.agent_offline': '🔴 La machine {name} est hors ligne', 'n.agent_online': '🟢 La machine {name} est de retour en ligne',
  'n.threshold': '⚠️ {name} : {metric} à {value} % (limite {limit} %)', 'n.threshold_ok': '✅ {name} : {metric} revenu à la normale ({value} %)',
  'n.sub_change': '🔔 {name} : {component} est maintenant {status}', 'n.reason': 'Raison', 'n.duration': 'Durée : {d}',
  'n.test': '✅ Notification de test de Vigil', 'n.maint_start': '🛠 Début de maintenance : {name}', 'n.maint_end': '✅ Fin de maintenance : {name}',
  'a.login': 'Connexion', 'a.password': 'Mot de passe', 'a.logout': 'Déconnexion', 'a.dashboard': 'Tableau de bord', 'a.monitors': 'Moniteurs',
  'a.ai': "Modèles d'IA", 'a.ai_channels': "Canaux d'IA", 'a.agents': 'Machines', 'a.probers': 'Sondes', 'a.subs': 'Abonnements',
  'a.repos': 'Dépôts', 'a.pages': 'Pages', 'a.themes': 'Thèmes', 'a.maint': 'Maintenance', 'a.channels': 'Canaux de notification',
  'a.rules': 'Règles', 'a.incidents': 'Incidents', 'a.groups': 'Groupes', 'a.settings': 'Paramètres', 'a.add': 'Ajouter',
  'a.edit': 'Modifier', 'a.delete': 'Supprimer', 'a.save': 'Enregistrer', 'a.cancel': 'Annuler', 'a.confirm_delete': 'Supprimer cet élément ?',
  'a.test': 'Tester', 'a.import': 'Importer les modèles', 'a.install': 'Installer', 'a.token': 'Copiez ce jeton maintenant. Il ne sera plus affiché.',
  'a.run_now': 'Vérifier', 'a.status': 'État', 'a.actions': 'Actions', 'a.saved': 'Enregistré', 'a.error': 'Erreur',
  'a.usage': "Utilisation D1 estimée aujourd'hui", 'a.reads': 'Lignes lues', 'a.writes': 'Lignes écrites', 'a.browse': 'Parcourir les modèles',
  'a.wrong_password': 'Mot de passe incorrect', 'a.install_cmd': "Commande d'installation", 'a.select': 'Choisir', 'a.none': 'Rien pour le moment',
};

const de: Dict = {
  'status.0': 'Ausgefallen', 'status.1': 'Betriebsbereit', 'status.2': 'Ausstehend', 'status.3': 'Wartung', 'status.4': 'Eingeschränkt',
  'overall.ok': 'Alle Systeme betriebsbereit', 'overall.partial': 'Teilausfall', 'overall.major': 'Schwerer Ausfall',
  'overall.degraded': 'Eingeschränkte Leistung', 'overall.maint': 'Wartungsarbeiten', 'overall.empty': 'Noch nichts anzuzeigen',
  uptime: 'Verfügbarkeit', latency: 'Latenz', today: 'Heute', updated: 'Aktualisiert {t}', incidents: 'Vorfälle',
  no_incidents: 'Keine Vorfälle in den letzten {n} Tagen', resolved: 'Behoben', ongoing: 'Laufend',
  maint_title: 'Geplante Wartung', maint_until: 'Bis {t}', maint_upcoming: 'Anstehende Wartung',
  page_maint: 'Wir führen gerade geplante Wartungsarbeiten durch und sind bald zurück.',
  online: 'Online', offline: 'Offline', cpu: 'CPU', mem: 'Arbeitsspeicher', disk: 'Festplatte', load: 'Last', net: 'Netzwerk',
  host_uptime: 'Laufzeit', compare: 'Vergleichen', select_compare: 'Maschinen zum Vergleichen auswählen',
  models: 'Modelle', ttft: 'Erstes Token', powered: 'Bereitgestellt von Vigil', language: 'Sprache', via: 'über {name}',
  history: '{n}-Tage-Verlauf', 'nav.monitors': 'Status', 'nav.servers': 'Server', 'nav.ai': 'KI-Modelle',
  no_data: 'Keine Daten', last_check: 'Letzte Prüfung', cert: 'Zertifikat', domain: 'Domain', days: '{n} T', rx: 'Eingang', tx: 'Ausgang',
  days_ago: 'vor {n} Tagen',
  'n.down': '🔴 {name} ist AUSGEFALLEN', 'n.up': '🟢 {name} ist wieder erreichbar', 'n.degraded': '🟡 {name} ist eingeschränkt',
  'n.cert': '🔐 Das Zertifikat von {name} läuft in {n} Tagen ab', 'n.domain': '🌐 Die Domain von {name} läuft in {n} Tagen ab',
  'n.agent_offline': '🔴 Maschine {name} ist offline', 'n.agent_online': '🟢 Maschine {name} ist wieder online',
  'n.threshold': '⚠️ {name}: {metric} bei {value} % (Grenze {limit} %)', 'n.threshold_ok': '✅ {name}: {metric} wieder normal ({value} %)',
  'n.sub_change': '🔔 {name}: {component} ist jetzt {status}', 'n.reason': 'Grund', 'n.duration': 'Dauer: {d}',
  'n.test': '✅ Testbenachrichtigung von Vigil', 'n.maint_start': '🛠 Wartung begonnen: {name}', 'n.maint_end': '✅ Wartung beendet: {name}',
  'a.login': 'Anmelden', 'a.password': 'Passwort', 'a.logout': 'Abmelden', 'a.dashboard': 'Übersicht', 'a.monitors': 'Monitore',
  'a.ai': 'KI-Modelle', 'a.ai_channels': 'KI-Kanäle', 'a.agents': 'Maschinen', 'a.probers': 'Prober', 'a.subs': 'Abonnements',
  'a.repos': 'Repositorys', 'a.pages': 'Seiten', 'a.themes': 'Designs', 'a.maint': 'Wartung', 'a.channels': 'Benachrichtigungskanäle',
  'a.rules': 'Regeln', 'a.incidents': 'Vorfälle', 'a.groups': 'Gruppen', 'a.settings': 'Einstellungen', 'a.add': 'Hinzufügen',
  'a.edit': 'Bearbeiten', 'a.delete': 'Löschen', 'a.save': 'Speichern', 'a.cancel': 'Abbrechen', 'a.confirm_delete': 'Dieses Element löschen?',
  'a.test': 'Testen', 'a.import': 'Modelle importieren', 'a.install': 'Installieren', 'a.token': 'Kopiere dieses Token jetzt. Es wird nicht erneut angezeigt.',
  'a.run_now': 'Jetzt prüfen', 'a.status': 'Status', 'a.actions': 'Aktionen', 'a.saved': 'Gespeichert', 'a.error': 'Fehler',
  'a.usage': 'Geschätzte D1-Nutzung heute', 'a.reads': 'Gelesene Zeilen', 'a.writes': 'Geschriebene Zeilen', 'a.browse': 'Vorlagen ansehen',
  'a.wrong_password': 'Falsches Passwort', 'a.install_cmd': 'Installationsbefehl', 'a.select': 'Auswählen', 'a.none': 'Noch nichts vorhanden',
};

const fa: Dict = {
  'status.0': 'قطع', 'status.1': 'فعال', 'status.2': 'در انتظار', 'status.3': 'در حال نگهداری', 'status.4': 'کاهش کارایی',
  'overall.ok': 'همه سامانه‌ها فعال هستند', 'overall.partial': 'قطعی بخشی', 'overall.major': 'قطعی گسترده',
  'overall.degraded': 'کاهش کارایی', 'overall.maint': 'در حال نگهداری', 'overall.empty': 'هنوز چیزی برای نمایش نیست',
  uptime: 'دسترس‌پذیری', latency: 'تأخیر', today: 'امروز', updated: 'به‌روزرسانی {t}', incidents: 'رخدادها',
  no_incidents: 'در {n} روز گذشته رخدادی نبوده است', resolved: 'برطرف شد', ongoing: 'در جریان',
  maint_title: 'نگهداری برنامه‌ریزی‌شده', maint_until: 'تا {t}', maint_upcoming: 'نگهداری پیش رو',
  page_maint: 'در حال انجام نگهداری برنامه‌ریزی‌شده هستیم و به‌زودی برمی‌گردیم.',
  online: 'برخط', offline: 'برون‌خط', cpu: 'پردازنده', mem: 'حافظه', disk: 'دیسک', load: 'بار', net: 'شبکه',
  host_uptime: 'مدت روشن بودن', compare: 'مقایسه', select_compare: 'ماشین‌ها را برای مقایسه انتخاب کنید',
  models: 'مدل‌ها', ttft: 'نخستین توکن', powered: 'قدرت گرفته از Vigil', language: 'زبان', via: 'از {name}',
  history: 'تاریخچه {n} روزه', 'nav.monitors': 'وضعیت', 'nav.servers': 'سرورها', 'nav.ai': 'مدل‌های هوش مصنوعی',
  no_data: 'داده‌ای نیست', last_check: 'آخرین بررسی', cert: 'گواهی', domain: 'دامنه', days: '{n} روز', rx: 'ورودی', tx: 'خروجی',
  days_ago: '{n} روز پیش',
  'n.down': '🔴 {name} قطع شد', 'n.up': '🟢 {name} دوباره فعال شد', 'n.degraded': '🟡 کارایی {name} کاهش یافته است',
  'n.cert': '🔐 گواهی {name} تا {n} روز دیگر منقضی می‌شود', 'n.domain': '🌐 دامنه {name} تا {n} روز دیگر منقضی می‌شود',
  'n.agent_offline': '🔴 ماشین {name} برون‌خط است', 'n.agent_online': '🟢 ماشین {name} دوباره برخط شد',
  'n.threshold': '⚠️ {name}: {metric} در {value}٪ (حد {limit}٪)', 'n.threshold_ok': '✅ {name}: {metric} به حالت عادی برگشت ({value}٪)',
  'n.sub_change': '🔔 {name}: وضعیت {component} اکنون {status} است', 'n.reason': 'علت', 'n.duration': 'مدت: {d}',
  'n.test': '✅ اعلان آزمایشی از Vigil', 'n.maint_start': '🛠 نگهداری آغاز شد: {name}', 'n.maint_end': '✅ نگهداری پایان یافت: {name}',
  'a.login': 'ورود', 'a.password': 'گذرواژه', 'a.logout': 'خروج', 'a.dashboard': 'پیشخوان', 'a.monitors': 'پایشگرها',
  'a.ai': 'مدل‌های هوش مصنوعی', 'a.ai_channels': 'کانال‌های هوش مصنوعی', 'a.agents': 'ماشین‌ها', 'a.probers': 'کاوشگرها', 'a.subs': 'اشتراک‌ها',
  'a.repos': 'مخزن‌ها', 'a.pages': 'صفحه‌ها', 'a.themes': 'پوسته‌ها', 'a.maint': 'نگهداری', 'a.channels': 'کانال‌های اعلان',
  'a.rules': 'قوانین مسیریابی', 'a.incidents': 'رخدادها', 'a.groups': 'گروه‌ها', 'a.settings': 'تنظیمات', 'a.add': 'افزودن',
  'a.edit': 'ویرایش', 'a.delete': 'حذف', 'a.save': 'ذخیره', 'a.cancel': 'لغو', 'a.confirm_delete': 'این مورد حذف شود؟',
  'a.test': 'آزمایش', 'a.import': 'وارد کردن مدل‌ها', 'a.install': 'نصب', 'a.token': 'این توکن را همین حالا کپی کنید. دوباره نمایش داده نمی‌شود.',
  'a.run_now': 'بررسی کن', 'a.status': 'وضعیت', 'a.actions': 'عملیات', 'a.saved': 'ذخیره شد', 'a.error': 'خطا',
  'a.usage': 'برآورد مصرف D1 امروز', 'a.reads': 'ردیف‌های خوانده‌شده', 'a.writes': 'ردیف‌های نوشته‌شده', 'a.browse': 'دیدن الگوها',
  'a.wrong_password': 'گذرواژه نادرست است', 'a.install_cmd': 'دستور نصب', 'a.select': 'انتخاب', 'a.none': 'هنوز چیزی نیست',
};

export const DICTS: Record<string, Dict> = { en, 'zh-TW': zhTW, ja, ko, es, fr, de, fa };

/** Normalize any language tag to a supported one. Simplified Chinese → English. */
export function normLang(tag: string | null | undefined, fallback = 'en'): string {
  if (!tag) return fallback;
  const t = tag.trim().toLowerCase().replace('_', '-');
  if (t.startsWith('zh')) {
    if (/^zh-(tw|hk|mo|hant)/.test(t)) return 'zh-TW';
    return DICTS[fallback] && fallback !== 'zh-TW' ? fallback : 'en';
  }
  const base = t.split('-')[0];
  return Object.keys(DICTS).find((k) => k.toLowerCase() === base) || fallback;
}

export function pickLang(req: Request, def = 'en'): string {
  const url = new URL(req.url);
  const q = url.searchParams.get('lang');
  if (q) return normLang(q, def);
  const c = req.headers.get('cookie')?.match(/(?:^|;\s*)lang=([^;]+)/)?.[1];
  if (c) return normLang(decodeURIComponent(c), def);
  const al = req.headers.get('accept-language') || '';
  for (const part of al.split(',')) {
    const tag = part.split(';')[0].trim();
    if (!tag) continue;
    if (/^zh(-cn|-sg|-hans|$)/i.test(tag)) continue; // skip Simplified/ambiguous Chinese
    const l = normLang(tag, '');
    if (l) return l;
  }
  return normLang(def);
}

export function t(lang: string, key: string, vars?: Record<string, string | number>): string {
  let s = DICTS[lang]?.[key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function translator(lang: string) {
  return (key: string, vars?: Record<string, string | number>) => t(lang, key, vars);
}
