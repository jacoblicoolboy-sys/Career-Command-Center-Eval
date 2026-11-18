const base = process.env.TEST_BASE_URL || "http://127.0.0.1:3100";
const password = process.env.TEST_PLATFORM_PASSWORD || "test-password";

function check(condition, message) {
  if (!condition) throw new Error(message);
  console.log(`OK ${message}`);
}

async function request(path, options = {}) {
  return fetch(`${base}${path}`, { redirect: "manual", ...options });
}

const anonymousHome = await request("/");
check(anonymousHome.status === 302, "anonymous home redirects to login");
check(anonymousHome.headers.get("location") === "/login?next=%2F", "home preserves the post-login destination");

const anonymousNotepad = await request("/projects/notepad/index.html");
check(anonymousNotepad.status === 302, "anonymous direct notepad URL is protected");

const anonymousApi = await request("/api/state");
check(anonymousApi.status === 401, "anonymous API returns 401");

const loginPage = await request("/login");
check(loginPage.status === 200 && (await loginPage.text()).includes("访问密码"), "password page renders");

const wrongLogin = await request("/login", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ password: "wrong", next: "/" }),
});
check(wrongLogin.status === 401, "wrong password is rejected");

const login = await request("/login", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ password, next: "/" }),
});
check(login.status === 303, "correct password logs in");
const cookie = login.headers.get("set-cookie")?.split(";")[0] || "";
check(cookie.startsWith("career_platform_sid="), "login sets the platform session cookie");

const home = await request("/", { headers: { Cookie: cookie } });
const homeHtml = await home.text();
check(home.status === 200 && homeHtml.includes('<div id="root">'), "authenticated home renders");
const assetPath = homeHtml.match(/<script[^>]+src="([^"]+)"/)?.[1];
check(Boolean(assetPath), "built frontend asset path is available");
const anonymousAsset = await request(assetPath);
check(anonymousAsset.status === 302, "static application assets are also protected");

const notepad = await request("/projects/notepad/index.html", { headers: { Cookie: cookie } });
const notepadHtml = await notepad.text();
check(notepad.status === 200 && notepadHtml.includes('id="btnHoldMic"'), "authenticated notepad includes hold-to-talk");
check(notepadHtml.includes("健康标签") && notepadHtml.includes("chip health"), "notepad includes health-tag UI");

const session = await request("/api/platform-auth/session", { headers: { Cookie: cookie } });
check(session.status === 200 && (await session.json()).authenticated === true, "session endpoint accepts the cookie");

const logout = await request("/logout", { method: "POST", headers: { Cookie: cookie } });
check(logout.status === 303 && /Max-Age=0/i.test(logout.headers.get("set-cookie") || ""), "logout clears the session cookie");

console.log("Production authentication smoke test passed.");
