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
