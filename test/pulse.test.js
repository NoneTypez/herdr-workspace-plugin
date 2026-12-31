import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TILES, TILE_MS, activityCells, addActivity, arcFile, arcSvg, cpuPercent, netTone, parseConnect, parseGpu, parseTopCpu, parseMemUsed, parsePing,
  pingLevel, pingText, pushSample, snap, tileAlpha,
  gpuShares, mbText, memMb, parseGpuClients, parsePsNames, parseTopProcs, topArgs,
} from "../lib/pulse.js";

test("ping: time from ping output, null when lost", () => {
  assert.equal(parsePing("64 bytes from 1.1.1.1: icmp_seq=0 ttl=58 time=4.399 ms"), 4.399);
  assert.equal(parsePing("Request timeout for icmp_seq 0\n1 packets transmitted, 0 packets received"), null);
  assert.equal(parsePing(undefined), null);
});

test("memory and cpu", () => {
  assert.equal(parseMemUsed("System-wide memory free percentage: 44%"), 56);
  assert.equal(parseMemUsed("garbage"), null);
  assert.equal(cpuPercent("%CPU\n 50.0\n 30.5\n 0.0\n", 10), 8);
  assert.equal(cpuPercent("%CPU\n 2000\n", 10), 100);
  assert.equal(cpuPercent("1", null), null);
});

test("arcs: snapped to 5 %, files and shapes", () => {
  assert.equal(snap(38), 40);
  assert.equal(snap(-3), 0);
  assert.equal(snap(140), 100);
  assert.equal(arcFile(7), "arcs/a005.svg");
  assert.equal(arcFile(100), "arcs/a100.svg");
  assert.ok(!arcSvg(0).includes("<path"));
  assert.match(arcSvg(50), /<path fill="#000" d="M20 1A19 19 0 0 1 20 39/);
  assert.match(arcSvg(75), / 0 1 1 /); // past half: the long arc
  assert.match(arcSvg(100), /evenodd/);
});

test("cardiogram: level, tone, text, window", () => {
  assert.equal(pingLevel(null), null);
  assert.equal(pingLevel(1), 0);
  assert.equal(pingLevel(5000), 1);
  assert.equal(netTone([5, 6, 7]), "net");
  assert.equal(netTone([5, 6, null]), "netLost");
  assert.equal(netTone([200, 210, 220, 5, 230]), "netSlow");
  assert.equal(pingText([]), "…");
  assert.equal(pingText([null]), "offline");
  assert.equal(pingText([4.399]), "4.4 ms");
  assert.equal(pingText([24.6]), "25 ms");
  assert.deepEqual(pushSample([1, 2, 3], 4, 3), [2, 3, 4]);
});

test("activity: one tile per 3 minutes, the most agents and any wait win, an hour kept", () => {
  const t0 = 1000 * TILE_MS;
  let tiles = addActivity([], t0, 1, false);
  tiles = addActivity(tiles, t0 + 1000, 3, false);
  tiles = addActivity(tiles, t0 + 2000, 0, true);
  assert.deepEqual(tiles, [{ b: 1000, max: 3, wait: true }]);
  tiles = addActivity(tiles, t0 + TILE_MS, 2, false);
  assert.equal(tiles.length, 2);
  tiles = addActivity(tiles, t0 + TILES * TILE_MS, 1, false);
  assert.deepEqual(tiles.map((x) => x.b), [1001, 1000 + TILES]);
  const cells = activityCells([{ b: 1000, max: 2, wait: false }], t0);
  assert.equal(cells.length, TILES);
  assert.deepEqual(cells.at(-1), { b: 1000, max: 2, wait: false, now: true });
  assert.equal(cells[0].max, 0);
  assert.equal(tileAlpha(0), 0);
  assert.equal(tileAlpha(9), 1);
});

test("gpu: Device Utilization % from ioreg", () => {
  assert.equal(parseGpu('"PerformanceStatistics" = {"Device Utilization %"=37,"Renderer Utilization %"=30}'), 37);
  assert.equal(parseGpu(""), null);
});

test("cpu from top: the last sample, 100 − idle", () => {
  const out = "CPU usage: 3.10% user, 2.00% sys, 94.90% idle \nProcesses: 1\nCPU usage: 50.86% user, 42.54% sys, 6.58% idle \n";
  assert.equal(parseTopCpu(out), 93);
  assert.equal(parseTopCpu("nothing"), null);
});

test("network probe: curl time_connect in seconds → ms; failure → null", () => {
  assert.equal(parseConnect("0.009603", 0), 9.6);
  assert.equal(parseConnect("0.000000", 28), null);
  assert.equal(parseConnect("0.000000", 0), null);
  assert.equal(parseConnect("", 7), null);
});

test("process popup: top rows from the last sample, MEM column → MB", () => {
  const out = [
    "Processes: 700 total", "CPU usage: 5.0% user, 5.0% sys, 90.0% idle", "",
    "PID    %CPU MEM   COMMAND", "1      99.0 10M   first sample", "",
    "CPU usage: 20.0% user, 10.0% sys, 70.0% idle", "",
    "PID    %CPU MEM   COMMAND      ",
    "30696  67.5 1351M dotnet       ",
    "42278  0.0  683M+ Google Chrome He",
    "0      8.0  2G-   kernel_task  ",
  ].join("\n");
  assert.deepEqual(parseTopProcs(out), [
    { pid: 30696, cpu: 67.5, mb: 1351, name: "dotnet" },
    { pid: 42278, cpu: 0, mb: 683, name: "Google Chrome He" },
    { pid: 0, cpu: 8, mb: 2048, name: "kernel_task" },
  ]);
  assert.deepEqual(parseTopProcs("no header"), []);
  assert.equal(memMb("512K"), 0.5);
  assert.equal(memMb("—"), null);
  assert.deepEqual(topArgs("mem", 1), ["-l", "1", "-s", "1", "-n", "5", "-o", "mem", "-stats", "pid,cpu,mem,command"]);
  assert.equal(mbText(683.4), "683 MB");
  assert.equal(mbText(2560), "2.5 GB");
});

test("process popup: GPU time per process from ioreg, share between two samples", () => {
  const sample = (ws, saf) => [
    "+-o AGXDeviceUserClient  <class AGXDeviceUserClient, id 0x1>",
    "    {", '      "AppUsage" = ()', '      "IOUserClientCreator" = "pid 399, WindowServer"', "    }",
    "+-o AGXDeviceUserClient  <class AGXDeviceUserClient, id 0x2>",
    "    {", `      "AppUsage" = ({"API"="Metal","lastSubmittedTime"=1,"accumulatedGPUTime"=${ws}},{"API"="Metal","accumulatedGPUTime"=1000})`,
    '      "IOUserClientCreator" = "pid 399, WindowServer"', "    }",
    "+-o AGXDeviceUserClient  <class AGXDeviceUserClient, id 0x3>",
    "    {", `      "AppUsage" = ({"API"="Metal","accumulatedGPUTime"=${saf}})`,
    '      "IOUserClientCreator" = "pid 960, com.apple.Safari"', "    }",
    "+-o AGXDeviceUserClient  <class AGXDeviceUserClient, id 0x4>", "    {", '      "AppUsage" = ()', "    }",
  ].join("\n");
  const a = parseGpuClients(sample(5000, 100));
  assert.deepEqual(a.get(399), { name: "WindowServer", ns: 6000 });
  assert.equal(a.size, 2);
  // 1 s apart: WindowServer used 0.25 s of GPU (25 %), Safari 0.5 s (50 %).
  const b = parseGpuClients(sample(5000 + 250e6, 100 + 500e6));
  b.set(7, { name: "new one", ns: 9e9 });
  assert.deepEqual(gpuShares(a, b, 1000), [
    { pid: 960, name: "com.apple.Safari", pct: 50 },
    { pid: 399, name: "WindowServer", pct: 25 },
  ]);
  assert.deepEqual(gpuShares(null, b, 1000), []);
  assert.deepEqual(gpuShares(b, a, 1000), []); // counters went down: no negative load
});

test("process popup: full names from ps", () => {
  const names = parsePsNames("  399 /System/Library/PrivateFrameworks/SkyLight.framework/Resources/WindowServer\n"
    + "42278 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome Helper (Renderer)\n");
  assert.equal(names.get(399), "WindowServer");
  assert.equal(names.get(42278), "Google Chrome Helper (Renderer)");
});
