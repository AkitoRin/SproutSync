/**
 * 用于把一条 JSON fixture 与 Topic 一起校验的只读 CLI。
 *
 * 在仓库根目录执行：
 *   node contract/mqtt-v1/check-fixture.mjs <fixture.json> <mqtt-topic>
 */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {validateMessage} from './validate.mjs';

const [,, fixturePath, topic] = process.argv;
if (!fixturePath || !topic) {
  console.error('用法: node contract/mqtt-v1/check-fixture.mjs <fixture.json> <mqtt-topic>');
  process.exitCode = 2;
} else {
  let message;
  try {
    message = JSON.parse(readFileSync(resolve(fixturePath), 'utf8'));
  } catch (error) {
    console.error(`读取或解析 JSON 失败: ${error.message}`);
    process.exitCode = 2;
  }

  if (message !== undefined) {
    const result = validateMessage(topic, message);
    console.log(result.ok ? 'PASS: 消息符合当前契约' : 'FAIL: 消息不符合当前契约');
    if (result.errors.length > 0) {
      for (const error of result.errors) console.log(`- ${error}`);
    }
    process.exitCode = result.ok ? 0 : 1;
  }
}
