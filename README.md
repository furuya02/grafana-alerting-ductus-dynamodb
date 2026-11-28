# grafana-alerting-ductus-dynamodb

English | [日本語](README.ja.md)

A sample that monitors per-room temperatures written to DynamoDB with Grafana alerting and sends notifications to Slack. Data is read through the OSS [Ductus (dynamodb-timeseries-api)](https://github.com/furuya02/dynamodb-timeseries-api). Ductus itself is not modified; this repository only provides the alerting configuration (Grafana provisioning) and a script that writes values.

- Evaluates the latest value (`latest=1`) every minute and fires when it stays above 29 °C for 5 minutes
- A multi-dimensional alert evaluated per room (key). The notification text contains the room name
- Notifications go to Slack (Incoming Webhook). The URL is passed through an environment variable and is never written to a file

## Layout

```
.
├── grafana/
│   ├── alerting/                   Alert rule, contact point (Slack), notification policy, message template
│   ├── failures/failures.yaml      Queries that do not work in alerting (for reproducing failures; not loaded by default)
│   ├── dashboards/                 Dashboard for checking
│   └── docker-compose.override.yml Overlay for the Ductus docker-compose.yml
└── scripts/put-latest.ts           Writes the current temperature every minute
```

## Requirements

- Node.js 22+, pnpm 10+
- Docker (local Grafana)
- AWS CLI v2 and an AWS account where CDK has been bootstrapped
- A Slack Incoming Webhook URL

## Setup

Place the two repositories side by side in the same directory (the relative paths in docker-compose.override.yml assume this layout).

### 0. Slack Incoming Webhook URL

Create the notification URL on the Slack side (it does not appear in the AWS deploy output).

1. Open https://api.slack.com/apps and click "Create New App"
2. In "Create new app", choose "Pick features" under "From scratch" and click "Continue"
3. In "Create from scratch" (Step 1 of 4), enter the App name and workspace, then click "Continue"
4. In "What it can do in Slack?" (Step 2 of 4), add incoming-webhook to Bot scopes and click "Continue"
5. In "What it can respond to in Slack?" (Step 3 of 4), add nothing and click "Continue"
6. In "Review your app" (Step 4 of 4), click "Create and Install"
7. In "Incoming Webhooks" in the left menu, click "Add New Webhook"
8. Choose the channel to post to and allow access
9. Copy the https://hooks.slack.com/services/... URL added to the "Webhook URL" list

The URL contains a secret. Do not write it to files or repositories ([Slack documentation](https://api.slack.com/messaging/webhooks)).

### 1. Deploy Ductus

Create the sample table (`-c sample=true`) and deploy with API key authentication. The room_temp dataset is included in the default config/datasets.yaml of Ductus.

```bash
git clone https://github.com/furuya02/grafana-alerting-ductus-dynamodb.git
git clone --branch v0.1.0 https://github.com/furuya02/dynamodb-timeseries-api.git
cd dynamodb-timeseries-api
pnpm install
export AWS_REGION=ap-northeast-1
pnpm cdk-deploy -c sample=true -c auth=apiKey
```

### 2. Start Grafana

In the Ductus directory, put the API key and the Slack webhook URL in environment variables, and start Grafana with this repository's docker-compose.override.yml.

- TSAPI_API_KEY: the result of the GetApiKeyCommand shown in the deploy output. Replace `<API key ID>` with the ID shown there
- SLACK_WEBHOOK_URL: the Slack Incoming Webhook URL (starting with https://hooks.slack.com/services/). It is not the Endpoint in the deploy output

If either of them is empty, docker compose stops with an error before starting.

```bash
export TSAPI_API_KEY=$(aws apigateway get-api-key --api-key <API key ID> --include-value --query value --output text)
echo ${#TSAPI_API_KEY}   # 40 means the key was retrieved (0 means it failed)
export SLACK_WEBHOOK_URL='https://hooks.slack.com/services/...'
pnpm grafana-config
docker compose -f grafana/docker-compose.yml -f ../grafana-alerting-ductus-dynamodb/grafana/docker-compose.override.yml up -d
```

The alerts and dashboards of this repository are loaded instead of the Ductus samples.

### 3. Write values

In another terminal, write the current temperature. By default it writes three rooms every minute, 20 times (20 minutes), and only room-02 is around 31 °C from minute 2 to minute 12. It stops after the 20th write. Press Ctrl+C to stop it earlier.

```bash
cd grafana-alerting-ductus-dynamodb
pnpm install
export AWS_REGION=ap-northeast-1
pnpm put-latest
```

## Verification

1. Open http://localhost:3000/ and log in as admin / admin (click "Skip" if asked to change the password). Open the menu with "≡" at the top left
2. In "Alerting" → "Alert rules", check that Room temperature is high goes Pending → Firing only for room-02 (about 7–8 minutes after the writes start)
3. Check that `[FIRING] Room temperature is high` arrives in Slack with room-02 and the temperature. `[RESOLVED]` arrives after minute 12
4. In "Dashboards" → folder "dynamodb-timeseries-api" → "Room temperature alert (Ductus)", check the latest values, the trend and the alert state (the folder name comes from the Ductus dashboard provisioning. The folder "grafana-alerting-ductus-dynamodb" holds the alert rule and has no dashboards)
5. Before you start writing, `[FIRING] DatasourceNoData` may arrive in Slack because there is no latest value. It resolves after the writes start

### Reproducing failures (optional)

Copy grafana/failures/failures.yaml into grafana/alerting/ and restart Grafana to try three queries that do not work in alerting. Remove it and restart again when done.

```bash
cp grafana/failures/failures.yaml grafana/alerting/
# In the Ductus directory
docker compose -f grafana/docker-compose.yml -f ../grafana-alerting-ductus-dynamodb/grafana/docker-compose.override.yml restart grafana
```

| Rule | Query | Result |
|---|---|---|
| Failure (1) | `interval=${__interval_ms}` | Error (the API returns 400) |
| Failure (2) | `key=${key:csv}` | Error (the API returns 400) |
| Failure (3) | Frontend parser (parser: simple) | NoData |

## Cleanup

```bash
# In the Ductus directory
docker compose -f grafana/docker-compose.yml -f ../grafana-alerting-ductus-dynamodb/grafana/docker-compose.override.yml down
pnpm cdk-destroy
```

Until Grafana is stopped, alert evaluation calls the API every minute. Stop Grafana and delete the stack when you are done.

## Cost

Request charges for API Gateway, Lambda and DynamoDB (on-demand), plus CloudWatch Logs. A check of a few hours is expected to cost less than $0.01 in ap-northeast-1.

## License

MIT
