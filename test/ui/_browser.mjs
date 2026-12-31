// 测试共用：加载 puppeteer-core 与本机浏览器（Chrome / Chromium / Edge）
// 可用环境变量覆盖：PUPPETEER_PATH（puppeteer-core.js 路径）、CHROME_PATH（浏览器可执行文件）
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export const CHROME = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME) {
  console.error('找不到 Chrome / Chromium / Edge；请用 CHROME_PATH 环境变量指定浏览器路径');
  process.exit(1);
}

let mod;
try {
  mod = await import('puppeteer-core');
} catch {
  if (!process.env.PUPPETEER_PATH) {
    console.error('缺 puppeteer-core：先在仓库根目录 npm install（或设 PUPPETEER_PATH 指向 puppeteer-core.js）');
    process.exit(1);
  }
  mod = await import(pathToFileURL(process.env.PUPPETEER_PATH).href);
}
export const puppeteer = mod.default ?? mod;
