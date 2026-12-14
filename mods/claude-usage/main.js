import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, layout, readTextFile, run, theme, window } from "herdr";

const USAGE_FILE = "claude-usage.json";
const BLOCK_ID = "usage";
const SIDEBAR_ID = "sidebar";
const EXPANDED_SIDEBAR_PX = 160;
const READ_INTERVAL_MS = 10000;
const MINUTE_MS = 60000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const STALE_AFTER_MS = 30 * MINUTE_MS;
const WARNING_PERCENT = 75;
const CRITICAL_PERCENT = 90;
const DARK_MARK_DARKENING = 0.16;
const HEADING_PX = 36;
const METER_PX = 54;
const BOTTOM_PAD_PX = 8;
const EMPTY_PX = 64;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const WINDOWS = {
  five_hour: { label: "Session", span: "5h", ms: 5 * HOUR_MS },
  seven_day: { label: "Week", span: "all models", ms: 7 * DAY_MS },
  seven_day_opus: { label: "Week", span: "Opus", ms: 7 * DAY_MS },
  seven_day_sonnet: { label: "Week", span: "Sonnet", ms: 7 * DAY_MS },
};

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function hexChannels(hex) {
  const match = /^#([0-9a-f]{6})/i.exec(hex ?? "");
  return match ? [0, 2, 4].map(i => parseInt(match[1].slice(i, i + 2), 16)) : null;
}

function isDarkTheme(t) {
  const channels = hexChannels(t.background);
  return channels ? (0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]) / 255 < 0.5 : true;
}

function markColor(t, color) {
  const channels = hexChannels(color);
  if (!channels || !isDarkTheme(t)) return color;
  return "#" + channels.map(v => Math.round(v * (1 - DARK_MARK_DARKENING)).toString(16).padStart(2, "0")).join("");
}

function levelOf(percent) {
  if (percent >= CRITICAL_PERCENT) return { tag: "near limit", ansi: "ansi1" };
  if (percent >= WARNING_PERCENT) return { tag: "high", ansi: "ansi3" };
  return null;
}

function toMillis(value) {
  if (typeof value === "number") return value < 1e12 ? value * 1000 : value;
  const parsed = Date.parse(value ?? "");
  return Number.isNaN(parsed) ? null : parsed;
}

function durationLabel(ms) {
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
}

function clockLabel(ms) {
  const date = new Date(ms);
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return new Date().toDateString() === date.toDateString() ? time : `${WEEKDAYS[date.getDay()]} ${time}`;
}

function windowLabel(key) {
  return WINDOWS[key] ?? { label: key.replace(/_/g, " "), span: "", ms: null };
}

function metersOf(rateLimits) {
  return Object.entries(rateLimits ?? {})
    .filter(([, value]) => typeof value?.used_percentage === "number")
    .sort(([a], [b]) => (a in WINDOWS ? Object.keys(WINDOWS).indexOf(a) : 99) - (b in WINDOWS ? Object.keys(WINDOWS).indexOf(b) : 99))
    .map(([key, value]) => ({ key, ...windowLabel(key), percent: value.used_percentage, resetsAt: toMillis(value.resets_at) }));
}

export default class ClaudeUsage extends View {
  init(_props, cx) {
    this.meters = [];
    this.updatedAt = null;
    this.text = undefined;
    this.missing = false;
    if (checking()) return;
    this.read(cx);
    cx.timer.every(READ_INTERVAL_MS, cx => {
      if (window()?.visible === false) return;
      this.read(cx);
    });
  }

  read(cx) {
    cx.spawn(async cx => {
      const text = await readTextFile(`${appHome()}/${USAGE_FILE}`).catch(() => null);
      if (text !== this.text) {
        this.text = text;
        this.parse(text);
        this.fitHeight();
      }
      cx.notify();
    });
  }

  parse(text) {
    this.missing = !text;
    if (!text) { this.meters = []; this.updatedAt = null; return; }
    try {
      const data = JSON.parse(text);
      this.meters = metersOf(data.rate_limits);
      this.updatedAt = toMillis(data.updatedAt);
    } catch {
      this.meters = [];
    }
  }

  fitHeight() {
    const wanted = this.meters.length ? HEADING_PX + this.meters.length * METER_PX + BOTTOM_PAD_PX : EMPTY_PX;
    const current = findNode(layout(), BLOCK_ID)?.size?.px;
    if (typeof current === "number" && current !== wanted) run("layout.resize", { id: BLOCK_ID, px: wanted });
  }

  heading(t, now) {
    const stale = this.updatedAt && now - this.updatedAt > STALE_AFTER_MS;
    const age = this.updatedAt ? (now - this.updatedAt < MINUTE_MS ? "now" : `${durationLabel(now - this.updatedAt)} ago`) : "";
    return h_flex().id("claude-usage-heading").h(30).flex_none().px(8).mx(8).mt(6).items_center().justify_between()
      .text_size(11.5).font_medium().text_color(t.dim)
      .tooltip(stale
        ? "From the last Claude Code reply. It refreshes while a Claude Code session is running."
        : "From Claude Code's status line, updated on each reply.")
      .child("Claude usage")
      .when(Boolean(age), el => el.child(div().font_normal().opacity(stale ? 1 : 0.8).text_color(stale ? t.ansi3 : t.dim).child(age)));
  }

  meter(t, meter, now) {
    const rolledOver = meter.resetsAt !== null && meter.resetsAt <= now;
    const percent = rolledOver ? 0 : Math.max(0, Math.min(100, meter.percent));
    const level = rolledOver ? null : levelOf(percent);
    const fill = markColor(t, level ? t[level.ansi] : t.accent);
    const elapsed = meter.ms && meter.resetsAt && !rolledOver
      ? Math.max(0, Math.min(100, 100 * (1 - (meter.resetsAt - now) / meter.ms)))
      : null;
    const reset = meter.resetsAt === null ? ""
      : rolledOver ? `reset at ${clockLabel(meter.resetsAt)}`
      : `resets ${clockLabel(meter.resetsAt)} · ${durationLabel(meter.resetsAt - now)}`;
    const pace = elapsed === null ? "" : ` The tick marks how much of the window has passed (${Math.round(elapsed)}%).`;

    return v_flex().id(`claude-usage-${meter.key}`).h(METER_PX).flex_none().px(8).mx(8).gap(4).justify_center().rounded(7)
      .hover(s => s.bg(t.hover))
      .tooltip(`${meter.label}${meter.span ? ` (${meter.span})` : ""}: ${rolledOver ? "reset, the next Claude Code reply updates it." : `${Math.round(percent)}% used.`}${pace}`)
      .child(h_flex().items_center().justify_between().gap(6).text_size(12.5)
        .child(h_flex().min_w(0).gap(5).items_center()
          .child(div().text_color(t.foreground).child(meter.label))
          .when(Boolean(meter.span), el => el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(meter.span))))
        .child(h_flex().flex_none().gap(5).items_center()
          .when(Boolean(level), el => el.child(div().text_size(11).text_color(t.dim).child(level.tag)))
          .child(div().text_color(rolledOver ? t.dim : t.foreground).child(`${Math.round(percent)}%`))))
      .child(div().relative().h(6).w_full().rounded(3).bg(t.hover)
        .when(percent > 0, el => el.child(div().absolute().left(0).top(0).h_full().w(`${Math.max(percent, 2)}%`).rounded(3).bg(fill)))
        .when(elapsed !== null, el => el.child(div().absolute().top(-2).h(10).w(2).rounded(1).left(`${elapsed}%`).bg(t.foreground).opacity(0.55))))
      .child(div().text_size(11).text_color(t.dim).truncate().child(reset));
  }

  rail(t, now) {
    const session = this.meters.find(m => m.key === "five_hour") ?? this.meters[0];
    if (!session) return div().size_full();
    const rolledOver = session.resetsAt !== null && session.resetsAt <= now;
    const percent = rolledOver ? 0 : Math.round(session.percent);
    const level = rolledOver ? null : levelOf(percent);
    return v_flex().id("claude-usage-rail").size_full().items_center().justify_center().gap(2)
      .tooltip(this.meters.map(m => `${m.label}${m.span ? ` (${m.span})` : ""}: ${Math.round(m.percent)}%`).join("\n"))
      .child(div().text_size(10.5).text_color(t.dim).child(session.span || session.label))
      .child(div().text_size(12).text_color(level ? t[level.ansi] : t.foreground).child(`${percent}%`));
  }

  render() {
    const t = theme();
    const now = Date.now();
    const sidebarPx = findNode(layout(), SIDEBAR_ID)?.size?.px;
    if (typeof sidebarPx === "number" && sidebarPx < EXPANDED_SIDEBAR_PX) return this.rail(t, now);
    const body = this.meters.length
      ? this.meters.map(m => this.meter(t, m, now))
      : [div().px(16).text_size(12).line_height("18px").text_color(t.dim)
        .child(this.missing || this.text === undefined
          ? "Shows up after Claude Code's next reply."
          : "Claude Code didn't report any limits. They show for Pro and Max plans.")];
    return v_flex().size_full().min_h(0).text_size(13).border_t(1).border_color(t.border)
      .child(this.heading(t, now))
      .children(body);
  }
}
