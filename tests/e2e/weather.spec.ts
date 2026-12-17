import { expect, test } from "@playwright/test";

test("快速输入天气城市只请求最终选择", async ({ page }) => {
  const requests: string[] = [];
  await page.route("https://weather.example.test/**", async (route) => {
    const headers = {
      "access-control-allow-origin": "http://127.0.0.1:1421",
      "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, OPTIONS",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/v1/weather") return route.abort();
    const city = url.searchParams.get("city") || "";
    requests.push(city);
    return route.fulfill({
      headers,
      json: {
        city,
        temperature: "20",
        condition: "模拟晴天",
        reportedAt: "12:00",
        fetchedAt: Date.now(),
        source: "高德地图",
      },
    });
  });
  await page.goto("/#/settings");
  await page.getByLabel("服务地址").fill("https://weather.example.test");
  await page.getByRole("button", { name: "保存设置", exact: true }).click();
  await expect(page.getByText(/设置已保存/)).toBeVisible();
  await page.goto("/#/");
  const city = page.getByRole("textbox", { name: "天气城市", exact: true });
  await city.pressSequentially("abc", { delay: 80 });
  await expect(page.getByText("abc · 模拟晴天")).toBeVisible();
  expect(requests).toEqual(["abc"]);
});

test("旧城市响应晚到时保留当前天气，限流后可重试", async ({ page }) => {
  const headers = {
    "access-control-allow-origin": "http://127.0.0.1:1421",
    "access-control-allow-headers": "Content-Type",
    "access-control-allow-methods": "GET, OPTIONS",
  };
  let releaseOld = () => {};
  let finishOld = () => {};
  const oldResponse = new Promise<void>((resolve) => { releaseOld = resolve; });
  const oldFinished = new Promise<void>((resolve) => { finishOld = resolve; });
  const cities: string[] = [];
  let deny = true;
  await page.route("https://weather.example.test/api/v1/weather?*", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const city = new URL(route.request().url()).searchParams.get("city") || "";
    cities.push(city);
    if (city === "杭州") await oldResponse;
    if (city === "成都" && deny) return route.fulfill({
      status: 429, headers, json: { code: "RATE_LIMITED" },
    });
    await route.fulfill({ headers, json: {
      city, condition: "模拟晴天", temperature: "20", reportedAt: "12:00",
      fetchedAt: Date.now(), source: "高德地图",
    } }).catch(() => {});
    if (city === "杭州") finishOld();
  });
  await page.goto("/#/settings");
  await page.getByLabel("服务地址").fill("https://weather.example.test");
  await page.getByRole("button", { name: "保存设置", exact: true }).click();
  await expect(page.getByText(/设置已保存/)).toBeVisible();
  await page.goto("/#/");
  const city = page.getByRole("textbox", { name: "天气城市" });
  try {
    await city.fill("杭州");
    await expect.poll(() => cities).toEqual(["杭州"]);
    await city.fill("成都");
    await expect(page.getByText(/成都 · 天气服务暂不可用/)).toBeVisible();
    deny = false;
    await page.getByRole("button", { name: "重试天气" }).click();
    await expect(page.getByText("成都 · 模拟晴天")).toBeVisible();
    releaseOld();
    await oldFinished;
    await expect(page.getByText("成都 · 模拟晴天")).toBeVisible();
    expect(cities).toEqual(["杭州", "成都", "成都"]);
  } finally {
    releaseOld();
  }
});
