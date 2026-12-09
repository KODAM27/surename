// Video driver for the SureName demo video (Aevum Builder Challenge #1).
// Drives the real web UI in headless Chrome with a mock injected EIP-1193 wallet
// (anvil test accounts #1 payer / #2 payee, local fork only) and records each
// scene with CDP screencast. No real wallet extension needed.
//
// Run:  cd web && node scripts/video-drive.mjs           (dry run, no recording)
//       cd web && RECORD=1 node scripts/video-drive.mjs  (records segments)
// Requires: anvil fork on :8555, `make deploy-surename-fork`, `make deal` for
// #1/#2, production web server on :3000 (`next start`).
// Output: /tmp/surename-video/frames/<seg>/frame-*.jpg + manifest.json
import { createRequire } from "node:module";
const require = createRequire("/home/hatch/workspace/tools/pptr/package.json");
const puppeteer = require("puppeteer");
import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http, defineChain } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const FORK_RPC = "http://127.0.0.1:8555";
const APP = "http://127.0.0.1:3000";
const OUT = "/tmp/surename-video";
const RECORD = process.env.RECORD === "1";

const PAYER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // anvil #1
const PAYEE = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"; // anvil #2
const KEYS = {
  [PAYER]: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  [PAYEE]: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
};

const fork = defineChain({
  id: 440050,
  name: "Aevum fork (local)",
  nativeCurrency: { name: "Test QDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [FORK_RPC] } },
  testnet: true,
});
const publicClient = createPublicClient({ chain: fork, transport: http(FORK_RPC) });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Mock wallet: every provider call is served by Node (viem) against the fork.
async function mockRpc(address, method, params = []) {
  const key = KEYS[address];
  const account = privateKeyToAccount(key);
  const wallet = createWalletClient({ account, chain: fork, transport: http(FORK_RPC) });
  switch (method) {
    case "eth_requestAccounts":
    case "eth_accounts":
      return [account.address];
    case "eth_chainId":
      return "0x6b6f2"; // 440050
    case "net_version":
      return "440050";
    case "wallet_switchEthereumChain":
    case "wallet_addEthereumChain":
      return null;
    case "wallet_getPermissions":
      return [];
    case "wallet_requestPermissions":
      return [{ parentCapability: "eth_accounts" }];
    case "eth_signTypedData_v4": {
      const data = JSON.parse(params[1]);
      return wallet.signTypedData({
        domain: data.domain,
        types: data.types,
        primaryType: data.primaryType,
        message: data.message,
      });
    }
    case "personal_sign":
      return wallet.signMessage({ message: { raw: params[0] } });
    case "eth_sign":
      return wallet.signMessage({ message: { raw: params[1] } });
    case "eth_sendTransaction": {
      const tx = params[0];
      return wallet.sendTransaction({
        to: tx.to,
        data: tx.data,
        value: tx.value ? BigInt(tx.value) : 0n,
        gas: tx.gas ? BigInt(tx.gas) : undefined,
        maxFeePerGas: tx.maxFeePerGas ? BigInt(tx.maxFeePerGas) : undefined,
        maxPriorityFeePerGas: tx.maxPriorityFeePerGas ? BigInt(tx.maxPriorityFeePerGas) : undefined,
      });
    }
    default:
      return publicClient.request({ method, params });
  }
}

// ---- Page helpers -----------------------------------------------------------
async function newPage(browser, address) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await page.exposeFunction("__mockRpc", (method, params) => mockRpc(address, method, params));
  await page.evaluateOnNewDocument(() => {
    const listeners = {};
    window.ethereum = {
      isMetaMask: true,
      isConnected: () => true,
      request: async ({ method, params }) => window.__mockRpc(method, params || []),
      send: async (method, params) => window.__mockRpc(method, params || []),
      on: (ev, cb) => {
        (listeners[ev] = listeners[ev] || []).push(cb);
      },
      removeListener: (ev, cb) => {
        listeners[ev] = (listeners[ev] || []).filter((f) => f !== cb);
      },
      removeAllListeners: (ev) => {
        if (ev) delete listeners[ev];
        else for (const k of Object.keys(listeners)) delete listeners[k];
      },
    };
  });
  page.on("pageerror", (e) => console.log("  [pageerror]", String(e).slice(0, 200)));
  return page;
}

async function clickButtonByText(page, re, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const ok = await page.evaluate((reSrc) => {
      const re = new RegExp(reSrc, "i");
      const btns = [...document.querySelectorAll("button")].filter((b) => b.offsetParent !== null && !b.disabled);
      const b = btns.find((x) => re.test((x.textContent || "").trim()));
      if (b) {
        b.scrollIntoView({ block: "center" });
        b.click();
        return (b.textContent || "").trim().slice(0, 80);
      }
      return null;
    }, re.source);
    if (ok) {
      console.log(`  clicked button: "${ok}"`);
      return ok;
    }
    await sleep(500);
  }
  throw new Error(`button /${re.source}/ not found/clickable within ${timeout}ms`);
}

async function waitForText(page, re, timeout = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const found = await page.evaluate((reSrc) => new RegExp(reSrc, "i").test(document.body.innerText), re.source);
    if (found) return true;
    await sleep(500);
  }
  const snippet = (await page.evaluate(() => document.body.innerText)).slice(0, 600);
  throw new Error(`text /${re.source}/ not found within ${timeout}ms. Page text:\n${snippet}`);
}

async function typeInto(page, selector, text) {
  await page.waitForSelector(selector, { timeout: 15000 });
  await page.click(selector);
  await page.keyboard.down("Control");
  await page.keyboard.press("a");
  await page.keyboard.up("Control");
  await page.type(selector, text, { delay: 25 });
}

async function connectWallet(page) {
  // wagmi auto-connects the injected wallet on load; only use the modal if needed.
  const state = await page.evaluate(() => {
    const btns = [...document.querySelectorAll("button")].map((b) => (b.textContent || "").trim());
    if (btns.some((t) => /0x[0-9a-fA-F]{2}…/.test(t))) return "connected";
    if (btns.some((t) => /connect wallet/i.test(t))) return "needs-connect";
    return "unknown";
  });
  if (state === "connected") {
    console.log("  wallet auto-connected");
    return;
  }
  await clickButtonByText(page, /connect wallet/);
  await sleep(1500);
  // Log the wallet options RainbowKit offers, then pick the injected one.
  const options = await page.evaluate(() =>
    [...document.querySelectorAll("button")].filter((b) => b.offsetParent !== null).map((b) => (b.textContent || "").trim().slice(0, 60)),
  );
  console.log("  wallet options:", JSON.stringify(options.slice(0, 12)));
  await clickButtonByText(page, /inject|browser wallet|metamask/, 15000);
  await waitForText(page, /0x[0-9a-fA-F]{2}…[0-9a-fA-F]{4}/, 20000); // short address appears in header
  console.log("  wallet connected");
}

// ---- Screencast recording ---------------------------------------------------
async function startRec(page, seg) {
  const dir = path.join(OUT, "frames", seg);
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.createCDPSession();
  let n = 0;
  let firstTs = null;
  let lastTs = null;
  cdp.on("Page.screencastFrame", async (ev) => {
    const ts = ev.metadata.timestamp;
    if (firstTs === null) firstTs = ts;
    lastTs = ts;
    n++;
    fs.writeFileSync(path.join(dir, `frame-${String(n).padStart(4, "0")}.jpg`), Buffer.from(ev.data, "base64"));
    await cdp.send("Page.screencastFrameAck", { sessionId: ev.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 72, everyNthFrame: 4, maxWidth: 1280, maxHeight: 720 });
  return {
    stop: async () => {
      await cdp.send("Page.stopScreencast").catch(() => {});
      await sleep(300);
      const dur = firstTs !== null && lastTs !== null ? lastTs - firstTs : 0;
      console.log(`  [${seg}] ${n} frames, ~${dur.toFixed(1)}s`);
      return { seg, frames: n, duration: dur };
    },
  };
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, "frames", `${name}.png`) });
}

// Slow scroll down and back up during a hold, so the screencast keeps
// producing frames (headless Chrome only emits frames when pixels change).
async function hold(page, ms) {
  const steps = Math.max(4, Math.round(ms / 600));
  const stepMs = ms / (steps * 2);
  for (let i = 0; i < steps; i++) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: "smooth" }), 120 * (i + 1));
    await sleep(stepMs);
  }
  for (let i = steps - 1; i >= 0; i--) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: "smooth" }), 120 * i);
    await sleep(stepMs);
  }
  await page.evaluate(() => window.scrollTo({ top: 0 }));
}

// ---- Main flow --------------------------------------------------------------
const manifest = { segments: {} };

async function main() {
  fs.mkdirSync(path.join(OUT, "frames"), { recursive: true });
  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1280,720", "--force-device-scale-factor=1"],
  });
  try {
    // SEG 0 — intro: home page, payer connected, 6/6 checks green.
    let page = await newPage(browser, PAYER);
    let rec = RECORD ? await startRec(page, "seg0-intro") : null;
    await page.goto(`${APP}/`, { waitUntil: "networkidle0", timeout: 60000 });
    await connectWallet(page);
    await waitForText(page, /Ready to build/);
    await hold(page, 5000);
    await shot(page, "seg0-home");
    if (rec) manifest.segments.seg0 = await rec.stop();
    console.log("SEG0 done");
    await page.close();

    // SEG 1 — register Sari as payee.
    page = await newPage(browser, PAYEE);
    rec = RECORD ? await startRec(page, "seg1-register") : null;
    await page.goto(`${APP}/register`, { waitUntil: "networkidle0", timeout: 60000 });
    await connectWallet(page);
    await typeInto(page, "#display-name", "Sari Wulandari");
    await typeInto(page, "#handle", "sari");
    await waitForText(page, /@sari is available/);
    await sleep(1500);
    await clickButtonByText(page, /Register @sari/);
    await waitForText(page, /Your registered name/);
    await waitForText(page, /Sari Wulandari/);
    await hold(page, 3000);
    await shot(page, "seg1-registered");
    if (rec) manifest.segments.seg1 = await rec.stop();
    console.log("SEG1 done");

    // SEG 2 — create request #1 (25 tUSD8, Invoice #12), same payee page.
    rec = RECORD ? await startRec(page, "seg2-request") : null;
    await page.goto(`${APP}/request`, { waitUntil: "networkidle0", timeout: 60000 });
    await typeInto(page, "#payer", PAYER);
    await typeInto(page, "#memo", "Invoice #12 — desain logo");
    await sleep(1000);
    await clickButtonByText(page, /Create request for 25 tUSD8/);
    await waitForText(page, /Request .* created/);
    const requestId = await page.evaluate(() => {
      const dts = [...document.querySelectorAll("dt")];
      const dt = dts.find((d) => /Request id/i.test(d.textContent || ""));
      return dt?.nextElementSibling?.textContent?.trim() || null;
    });
    if (!requestId || !/^0x[0-9a-fA-F]{64}$/.test(requestId)) throw new Error(`bad requestId: ${requestId}`);
    manifest.requestId1 = requestId;
    console.log("  requestId1:", requestId);
    await hold(page, 3000);
    await shot(page, "seg2-request-created");
    if (rec) manifest.segments.seg2 = await rec.stop();
    console.log("SEG2 done");
    await page.close();

    // SEG 3 — payer funds gasless (EIP-3009 via relayer).
    page = await newPage(browser, PAYER);
    rec = RECORD ? await startRec(page, "seg3-pay") : null;
    await page.goto(`${APP}/pay/${requestId}?memo=${encodeURIComponent("Invoice #12 — desain logo")}`, {
      waitUntil: "networkidle0",
      timeout: 60000,
    });
    await connectWallet(page);
    await waitForText(page, /You are paying: Sari Wulandari \(@sari\)/);
    await sleep(2000);
    await page.evaluate(() => {
      const cb = document.querySelector('input[type="checkbox"]');
      if (cb && !cb.checked) cb.click();
    });
    await sleep(1500);
    await clickButtonByText(page, /Sign & fund 25 tUSD8/);
    await waitForText(page, /Funded 25 tUSD8/);
    await hold(page, 4000);
    await shot(page, "seg3-funded");
    if (rec) manifest.segments.seg3 = await rec.stop();
    console.log("SEG3 done");
    await page.close();

    // SEG 4 — payee claims, then receipt page.
    page = await newPage(browser, PAYEE);
    rec = RECORD ? await startRec(page, "seg4-claim") : null;
    await page.goto(`${APP}/pay/${requestId}`, { waitUntil: "networkidle0", timeout: 60000 });
    await connectWallet(page);
    await waitForText(page, /Claimed|Funded/);
    await clickButtonByText(page, /Claim 25 tUSD8/);
    await waitForText(page, /Request claimed/);
    await sleep(3000);
    await page.goto(`${APP}/receipts/${requestId}`, { waitUntil: "networkidle0", timeout: 60000 });
    await waitForText(page, /Matches the payee's current registered name|Claimed/);
    await hold(page, 4000);
    await shot(page, "seg4-receipt");
    if (rec) manifest.segments.seg4 = await rec.stop();
    console.log("SEG4 done");

    // SEG 5 — negative case: request #2, release name, payer sees the red banner.
    rec = RECORD ? await startRec(page, "seg5a-release") : null;
    await page.goto(`${APP}/request`, { waitUntil: "networkidle0", timeout: 60000 });
    await typeInto(page, "#payer", PAYER);
    await page.evaluate(() => {
      const el = document.querySelector("#amount");
      el.focus();
    });
    await page.click("#amount");
    await page.keyboard.down("Control");
    await page.keyboard.press("a");
    await page.keyboard.up("Control");
    await page.type("#amount", "7", { delay: 25 });
    await typeInto(page, "#memo", "Invoice #13 — revisi");
    await sleep(1000);
    await clickButtonByText(page, /Create request for 7 tUSD8/);
    await waitForText(page, /Request .* created/);
    const requestId2 = await page.evaluate(() => {
      const dts = [...document.querySelectorAll("dt")];
      const dt = dts.find((d) => /Request id/i.test(d.textContent || ""));
      return dt?.nextElementSibling?.textContent?.trim() || null;
    });
    if (!requestId2 || !/^0x[0-9a-fA-F]{64}$/.test(requestId2)) throw new Error(`bad requestId2: ${requestId2}`);
    manifest.requestId2 = requestId2;
    console.log("  requestId2:", requestId2);
    await sleep(2000);
    await page.goto(`${APP}/register`, { waitUntil: "networkidle0", timeout: 60000 });
    await clickButtonByText(page, /Release name & handle/);
    await sleep(800);
    await clickButtonByText(page, /Yes, release it/);
    await waitForText(page, /Claim a name/);
    await sleep(2000);
    if (rec) manifest.segments.seg5a = await rec.stop();
    await page.close();

    page = await newPage(browser, PAYER);
    rec = RECORD ? await startRec(page, "seg5b-red-banner") : null;
    await page.goto(`${APP}/pay/${requestId2}`, { waitUntil: "networkidle0", timeout: 60000 });
    await connectWallet(page);
    await waitForText(page, /Address not registered — name cannot be verified/);
    await hold(page, 5000);
    await shot(page, "seg5-red-banner");
    if (rec) manifest.segments.seg5b = await rec.stop();
    console.log("SEG5 done");

    // SEG 6 — outro: home page as payer.
    rec = RECORD ? await startRec(page, "seg6-outro") : null;
    await page.goto(`${APP}/`, { waitUntil: "networkidle0", timeout: 60000 });
    await waitForText(page, /Check the name before you send/);
    await hold(page, 6000);
    await shot(page, "seg6-home");
    if (rec) manifest.segments.seg6 = await rec.stop();
    console.log("SEG6 done");
    await page.close();

    fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
    console.log("MANIFEST:", JSON.stringify(manifest, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error("DRIVER FAILED:", e);
  try {
    fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
  } catch {}
  process.exit(1);
});
