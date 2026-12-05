export default {
  title: '従業員ワークベンチ',
  nav: {
    home: 'ホーム',
    tasks: 'タスク',
    bots: 'デジタル社員',
  },
  login: {
    title: 'ワークベンチにログイン',
    description: '社員番号とパスワードでログインします',
    userId: '社員番号',
    password: 'パスワード',
    submit: 'ログイン',
    submitting: 'ログイン中…',
  },
  account: {
    userId: '社員番号 {{id}}',
    logout: 'ログアウト',
  },
  home: {
    greeting: '今日は何をしますか？',
    placeholder: 'やりたいことを書いて、デジタル社員に任せましょう',
    pickBot: 'デジタル社員を選択',
    noBots: '利用できるデジタル社員はまだいません',
    recentTasks: '最近のタスク',
    noTasks: 'タスクはまだありません。上でメッセージを送って始めましょう。',
    myBots: '利用できるデジタル社員',
    viewAll: 'すべて表示',
  },
  bots: {
    title: 'デジタル社員',
    description: 'あなたに割り当てられたデジタル社員とパーソナルアシスタント',
    kind: {
      digital_employee: 'デジタル社員',
      assistant: 'パーソナルアシスタント',
    },
    empty: 'あなたに割り当てられたデジタル社員はまだいません',
    noDescription: '説明はありません',
    start: 'タスクを始める',
  },
  tasks: {
    untitled: '新しいタスク',
    select: '左からタスクを選ぶか、新しいタスクを作成してください。',
    newTask: '新しいタスク',
    search: 'タスクを検索',
    noResults: 'タスクが見つかりません',
    loading: 'タスクを読み込み中',
    running: '実行中',
    today: '今日',
    yesterday: '昨日',
    earlier: 'それ以前',
    rename: '名前を変更',
    renameLabel: 'タスク名',
    delete: '削除',
    moreOptions: 'その他の操作',
  },
  thread: {
    welcome: '何をお手伝いしましょうか？',
    placeholder: 'メッセージを入力…',
    inputLabel: 'メッセージ入力欄',
    send: '送信',
    stop: '停止',
    cancelSending: '送信を取り消す',
    resume: '再開',
    resumeGenerating: '生成を再開',
    refresh: '再生成',
    copy: 'コピー',
    helpful: '役に立った',
    notHelpful: '役に立たなかった',
    more: 'その他',
    exportMarkdown: 'Markdown としてエクスポート',
    edit: '編集',
    cancel: 'キャンセル',
    update: '更新',
    previous: '前へ',
    next: '次へ',
    scrollToBottom: '一番下へスクロール',
    loadEarlier: '以前のメッセージを読み込む',
    loadingEarlier: '以前のメッセージを読み込み中',
    loadingConversation: '会話を読み込み中',
    working: '処理中',
    reasoning: '思考過程',
  },
  tool: {
    queued: '待機中',
    running: 'ツールを実行中',
    waiting: '承認待ち',
    cancelled: 'ツールをキャンセルしました',
    failed: 'ツールが失敗しました',
    used: 'ツールを使用しました',
    result: '結果',
    error: 'エラー',
    cancelledReason: 'キャンセルされました',
    calls: '{{count}} 件のツール呼び出し',
  },
  errors: {
    bad_request:
      'リクエストが不完全か形式が正しくありません。確認して再試行してください。',
    invalid_credentials: '社員番号またはパスワードが正しくありません。',
    second_factor_unsupported:
      'このアカウントは二段階認証を使用しており、ワークベンチはまだ対応していません。管理者に連絡してください。',
    too_many_attempts:
      '試行回数が多すぎます。しばらくしてから再試行してください。',
    busy: 'サービスが混み合っています。しばらくしてから再試行してください。',
    not_supported: 'このデプロイでは従業員ワークベンチを利用できません。',
    authentication_unavailable:
      'ログインサービスが一時的に利用できません。しばらくしてから再試行してください。',
    not_employee: 'このアカウントは従業員アカウントではありません。',
    not_assigned: 'このデジタル社員はあなたに割り当てられていません。',
    task_not_found: 'タスクが存在しないか、削除されました。',
    no_route:
      'このデジタル社員はまだ設定されていません。管理者に連絡してください。',
    processor_not_found:
      'このデジタル社員の処理フローを利用できません。管理者に連絡してください。',
    assistant_monthly_tokens_exhausted:
      'パーソナルアシスタントの今月の利用枠を使い切りました。',
    assistant_owner_not_assigned:
      'パーソナルアシスタントがまだあなたに紐付けられていません。管理者に連絡してください。',
    assistant_disabled: 'パーソナルアシスタントは無効になっています。',
    task_busy:
      'このタスクはまだ前のメッセージに回答中です。終わるまで待つか、先に停止してください。',
    cancelled: '停止しました。',
    runner:
      'デジタル社員の実行中にエラーが発生しました。しばらくしてから再試行してください。',
    runner_not_found:
      'このデジタル社員のランナーが存在しません。管理者に連絡してください。',
    runner_not_authorized:
      'このデジタル社員のランナーは承認されていません。管理者に連絡してください。',
    runner_protocol_error:
      'このデジタル社員のランナーから読み取れない応答が返されました。',
    invalid_request: 'デジタル社員はこのメッセージを処理できませんでした。',
    runner_error:
      'デジタル社員の実行中にエラーが発生しました。しばらくしてから再試行してください。',
    network:
      'サーバーとの接続が切れました。ネットワークを確認して再試行してください。',
    unknown: '問題が発生しました。しばらくしてから再試行してください。',
  },
};
