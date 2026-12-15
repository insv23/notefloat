// 自定义浮层提示（Tooltip）：接管全站所有可交互控件的悬浮说明，替代外观简陋、
// 延迟不可控的浏览器原生 title 提示。
// 职责：在 document.body 上维护单个复用浮层节点，通过 document 事件委托监听带有
// data-tooltip 属性的元素；支持附带快捷键徽标（data-tooltip-key）和仅截断时显示
// （data-tooltip-truncated），自动根据视口边缘防裁切并上下翻转定位。
// 输入为控件上的 data-tooltip* 属性及 setTooltip/hideTooltip 调用，输出为浮层的
// 显隐与定位；不干预目标控件本身的点击或键盘行为。

const COLD_DELAY_MS = 380;
const WARM_DELAY_MS = 60;
const WARM_WINDOW_MS = 350;
const GAP_PX = 6;
const VIEWPORT_MARGIN_PX = 8;

const tip = document.createElement("div");
tip.className = "tooltip";
tip.setAttribute("role", "tooltip");
tip.setAttribute("aria-hidden", "true");

const labelEl = document.createElement("span");
labelEl.className = "tooltip-label";
const keyEl = document.createElement("span");
keyEl.className = "tooltip-key";
tip.append(labelEl, keyEl);

let currentTarget: HTMLElement | null = null;
let showTimer = 0;
let visible = false;
let lastHiddenAt = -Infinity;

export interface TooltipOptions {
  /** 仅当目标元素文字发生省略截断时显示，避免短标题频繁弹出冗余提示。 */
  onlyIfTruncated?: boolean;
}

/** setTooltip 为元素设置自定义提示文案与可选快捷键，并移除原生 title 防止双重弹窗。 */
export function setTooltip(el: HTMLElement, text: string, key?: string, options?: TooltipOptions): void {
  el.removeAttribute("title");
  if (!text) {
    delete el.dataset.tooltip;
    delete el.dataset.tooltipKey;
    delete el.dataset.tooltipTruncated;
    if (currentTarget === el) hideTooltip();
    return;
  }
  el.dataset.tooltip = text;
  if (key) {
    el.dataset.tooltipKey = key;
  } else {
    delete el.dataset.tooltipKey;
  }
  if (options?.onlyIfTruncated) {
    el.dataset.tooltipTruncated = "true";
  } else {
    delete el.dataset.tooltipTruncated;
  }
  if (currentTarget === el && visible) {
    renderAndPlace(el);
  }
}

function shouldShow(el: HTMLElement): boolean {
  if (!el.isConnected || !el.dataset.tooltip) return false;
  if (el.dataset.tooltipTruncated === "true" && el.scrollWidth <= el.clientWidth + 1) {
    return false;
  }
  return true;
}

function renderAndPlace(el: HTMLElement): void {
  if (!shouldShow(el)) {
    hideTooltip();
    return;
  }
  labelEl.textContent = el.dataset.tooltip ?? "";
  const key = el.dataset.tooltipKey ?? "";
  keyEl.textContent = key;
  keyEl.hidden = key === "";

  // 先置于左上角以获取真实渲染尺寸，再计算最终坐标。
  tip.style.left = "0px";
  tip.style.top = "0px";
  const tipWidth = tip.offsetWidth;
  const tipHeight = tip.offsetHeight;
  const rect = el.getBoundingClientRect();

  const maxLeft = Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - tipWidth - VIEWPORT_MARGIN_PX);
  const left = Math.min(maxLeft, Math.max(VIEWPORT_MARGIN_PX, rect.left + (rect.width - tipWidth) / 2));

  let top = rect.bottom + GAP_PX;
  let placedAbove = false;
  if (top + tipHeight > window.innerHeight - VIEWPORT_MARGIN_PX) {
    const above = rect.top - tipHeight - GAP_PX;
    if (above >= VIEWPORT_MARGIN_PX) {
      top = above;
      placedAbove = true;
    } else {
      top = Math.max(VIEWPORT_MARGIN_PX, window.innerHeight - tipHeight - VIEWPORT_MARGIN_PX);
    }
  }

  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
  tip.classList.toggle("is-above", placedAbove);
  tip.classList.add("is-visible");
  tip.setAttribute("aria-hidden", "false");
  visible = true;
}

/** hideTooltip 立即收起当前提示并取消等待中的延迟显示。 */
export function hideTooltip(): void {
  window.clearTimeout(showTimer);
  showTimer = 0;
  currentTarget = null;
  if (visible) {
    visible = false;
    lastHiddenAt = performance.now();
    tip.classList.remove("is-visible");
    tip.setAttribute("aria-hidden", "true");
  }
}

function findTooltipHost(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  return node.closest<HTMLElement>("[data-tooltip]");
}

function scheduleShow(target: HTMLElement): void {
  window.clearTimeout(showTimer);
  showTimer = 0;
  if (!shouldShow(target)) {
    hideTooltip();
    return;
  }
  currentTarget = target;
  const warm = visible || performance.now() - lastHiddenAt < WARM_WINDOW_MS;
  const delay = warm ? WARM_DELAY_MS : COLD_DELAY_MS;
  showTimer = window.setTimeout(() => {
    showTimer = 0;
    if (currentTarget !== target) return;
    renderAndPlace(target);
  }, delay);
}

/** watchTooltips 挂载浮层并启动全局悬浮监听，在应用启动时调用一次。 */
export function watchTooltips(): void {
  if (!tip.isConnected) document.body.append(tip);

  document.addEventListener("mouseover", (event) => {
    const host = findTooltipHost(event.target);
    if (host === currentTarget) return;
    if (!host) {
      hideTooltip();
      return;
    }
    scheduleShow(host);
  });

  document.addEventListener("mouseout", (event) => {
    if (!currentTarget) return;
    const next = findTooltipHost(event.relatedTarget);
    if (next === currentTarget) return;
    if (next) {
      scheduleShow(next);
    } else {
      hideTooltip();
    }
  });

  document.addEventListener("pointerdown", hideTooltip, true);
  document.addEventListener("keydown", hideTooltip, true);
  document.addEventListener("scroll", hideTooltip, { capture: true, passive: true });
  window.addEventListener("blur", hideTooltip);
}
