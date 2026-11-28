// ---------------------------------------------------------------
// 現在時刻の温度を 1 分ごとに書き込む（アラートの動作確認用）
//   pnpm put-latest                         … 20 分間。room-02 だけ 2〜12 分目に 31 ℃
//   pnpm put-latest --minutes 30 --hot room-03 --hot-from 5 --hot-to 20
// 書き込み先は Ductus の cdk deploy -c sample=true で作られるテーブル
// ---------------------------------------------------------------
import { parseArgs } from 'node:util';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const { values: args } = parseArgs({
  options: {
    table: { type: 'string', default: 'dynamodb-timeseries-api-sample' },
    minutes: { type: 'string', default: '20' },
    hot: { type: 'string', default: 'room-02' },
    'hot-from': { type: 'string', default: '2' },
    'hot-to': { type: 'string', default: '12' },
  },
});
const ROOMS = ['room-01', 'room-02', 'room-03'];
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION ?? 'ap-northeast-1' }));
const round1 = (v: number) => Math.round(v * 10) / 10;

for (let m = 0; m < Number(args.minutes); m++) {
  const ts = Date.now();
  const hot = m >= Number(args['hot-from']) && m < Number(args['hot-to']);
  const items = ROOMS.map((room) => ({
    deviceId: room,
    ts,
    // 通常は 24〜26 ℃。対象の部屋だけ、指定した時間帯に 31 ℃前後にする
    temperature: round1(room === args.hot && hot ? 31 + Math.random() : 24 + Math.random() * 2),
    humidity: round1(45 + Math.random() * 10),
  }));
  await doc.send(new BatchWriteCommand({ RequestItems: { [args.table]: items.map((Item) => ({ PutRequest: { Item } })) } }));
  console.log(new Date(ts).toISOString(), items.map((i) => `${i.deviceId}=${i.temperature}`).join(' '));
  await new Promise((r) => setTimeout(r, 60_000));
}
