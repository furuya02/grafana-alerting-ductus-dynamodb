# grafana-alerting-ductus-dynamodb

[English](README.md) | 日本語

DynamoDB に書き込まれる部屋ごとの温度を、Grafana のアラートで監視し、Slack に通知するサンプルです。データの読み出しには OSS の [Ductus（dynamodb-timeseries-api）](https://github.com/furuya02/dynamodb-timeseries-api) を使います。Ductus のコードは変えず、アラートの設定ファイル（Grafana の provisioning）と、値を書き込むスクリプトだけを用意しています。

- 最新値（`latest=1`）を 1 分ごとに評価し、29 ℃を超えた状態が 5 分続いたら発火します
- 部屋（key）ごとに評価する多次元アラートです。通知の文面には部屋の名前が入ります
- 通知先は Slack（Incoming Webhook）です。URL は環境変数で渡し、ファイルには書きません

## 構成

```
.
├── grafana/
│   ├── alerting/                   アラートルール・通知先（Slack）・通知ポリシー・文面のテンプレート
│   ├── failures/failures.yaml      アラートでは動かない書き方（失敗の再現用。既定では読み込まない）
│   ├── dashboards/                 確認用のダッシュボード
│   └── docker-compose.override.yml Ductus の docker-compose.yml に重ねる設定
└── scripts/put-latest.ts           現在時刻の温度を 1 分ごとに書き込む
```

## 必要なもの

- Node.js 22 以上、pnpm 10 以上
- Docker（ローカルの Grafana）
- AWS CLI v2、CDK の bootstrap が済んだ AWS アカウント
- Slack の Incoming Webhook の URL

## 構築手順

2 つのリポジトリを、同じディレクトリに並べて置きます（docker-compose.override.yml の相対パスがこの配置を前提にしています）。

### 0. Slack の Incoming Webhook の URL

通知先の URL を Slack 側で発行します（AWS のデプロイの出力には出てきません）。

1. https://api.slack.com/apps を開き、「Create New App」を押します
2. 「Create new app」で、「From scratch」の「Pick features」を選び、「Continue」を押します
3. 「Create from scratch」（Step 1 of 4）で、App name とワークスペースを指定して「Continue」を押します
4. 「What it can do in Slack?」（Step 2 of 4）で、incoming-webhook を Bot scopes に追加して「Continue」を押します
5. 「What it can respond to in Slack?」（Step 3 of 4）は、何も追加せずに「Continue」を押します
6. 「Review your app」（Step 4 of 4）で、「Create and Install」を押します
7. 左のメニューの「Incoming Webhooks」で、「Add New Webhook」を押します
8. 通知を送るチャンネルを選び、「許可する」を押します
9. 「Webhook URL」の一覧に追加された https://hooks.slack.com/services/... をコピーします

URL には秘密の情報が含まれます。ファイルやリポジトリには書かないでください（[Slack のドキュメント](https://api.slack.com/messaging/webhooks)）。

### 1. Ductus のデプロイ

サンプルのテーブル（`-c sample=true`）を作り、API キー認証でデプロイします。データセット room_temp は Ductus の既定の config/datasets.yaml に入っています。

```bash
git clone https://github.com/furuya02/grafana-alerting-ductus-dynamodb.git
git clone --branch v0.1.0 https://github.com/furuya02/dynamodb-timeseries-api.git
cd dynamodb-timeseries-api
pnpm install
export AWS_REGION=ap-northeast-1
pnpm cdk-deploy -c sample=true -c auth=apiKey
```

### 2. Grafana の起動

Ductus のディレクトリで、API キーと Slack の Webhook の URL を環境変数に入れ、このリポジトリの docker-compose.override.yml を重ねて起動します。

- TSAPI_API_KEY: デプロイの出力の GetApiKeyCommand を実行した結果です。`<API キー ID>` は、出力に表示される ID に置き換えます
- SLACK_WEBHOOK_URL: Slack の Incoming Webhook の URL（https://hooks.slack.com/services/ で始まるもの）です。デプロイの出力の Endpoint ではありません

どちらかが空のままだと、docker compose が起動前にエラーで止まります。

```bash
export TSAPI_API_KEY=$(aws apigateway get-api-key --api-key <API キー ID> --include-value --query value --output text)
echo ${#TSAPI_API_KEY}   # 40 なら取得できている（0 なら失敗）
export SLACK_WEBHOOK_URL='https://hooks.slack.com/services/...'
pnpm grafana-config
docker compose -f grafana/docker-compose.yml -f ../grafana-alerting-ductus-dynamodb/grafana/docker-compose.override.yml up -d
```

Ductus のサンプルのアラートとダッシュボードの代わりに、このリポジトリのものが読み込まれます。

### 3. 値の書き込み

別のターミナルで、現在時刻の温度を書き込みます。既定では、1 分ごとに 3 部屋分を 20 回（20 分）書き込み、room-02 だけ 2〜12 分目に 31 ℃前後にします。20 回書き込むと終わります。途中で止めるときは Ctrl+C を押します。

```bash
cd grafana-alerting-ductus-dynamodb
pnpm install
export AWS_REGION=ap-northeast-1
pnpm put-latest
```

## 動作確認

1. http://localhost:3000/ を開き、admin / admin でログインします（パスワードの変更を求められたら「Skip」）。メニューは左上の「≡」から開きます
2. 「Alerting」→「Alert rules」で、Room temperature is high が room-02 だけ Pending → Firing になることを確かめます（書き込みの開始から 7〜8 分程度）
3. Slack に `[FIRING] Room temperature is high` が届き、文面に room-02 と温度が入っていることを確かめます。12 分目以降に `[RESOLVED]` が届きます
4. 「Dashboards」→ フォルダ「dynamodb-timeseries-api」→「Room temperature alert (Ductus)」で、最新値・推移・アラートの状態を確かめます（フォルダ名は Ductus のダッシュボードの読み込み設定によるもの。フォルダ「grafana-alerting-ductus-dynamodb」はアラートルール用で、ダッシュボードはありません）
5. 書き込みを始める前は、最新値がないため Slack に `[FIRING] DatasourceNoData` が届くことがあります。書き込みを始めると解消します

### 失敗の再現（任意）

grafana/failures/failures.yaml を grafana/alerting/ にコピーして Grafana を再起動すると、アラートでは動かない 3 つの書き方を試せます。確認が終わったら削除して、もう一度再起動します。

```bash
cp grafana/failures/failures.yaml grafana/alerting/
# Ductus のディレクトリで
docker compose -f grafana/docker-compose.yml -f ../grafana-alerting-ductus-dynamodb/grafana/docker-compose.override.yml restart grafana
```

| ルール | 書き方 | 結果 |
|---|---|---|
| Failure (1) | `interval=${__interval_ms}` | Error（API が 400 を返す） |
| Failure (2) | `key=${key:csv}` | Error（API が 400 を返す） |
| Failure (3) | Parser をフロントエンド（parser: simple） | NoData |

## 片付け

```bash
# Ductus のディレクトリで
docker compose -f grafana/docker-compose.yml -f ../grafana-alerting-ductus-dynamodb/grafana/docker-compose.override.yml down
pnpm cdk-destroy
```

Grafana を止めるまで、アラートの評価で 1 分ごとに API が呼ばれます。確認が終わったら、Grafana を止めてスタックを削除してください。

## 費用

API Gateway・Lambda・DynamoDB（オンデマンド）のリクエスト課金と、CloudWatch Logs です。数時間の確認であれば、ap-northeast-1 で $0.01 未満の見込みです。

## ライセンス

MIT
