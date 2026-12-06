const toastElement = document.querySelector("#toast");
const promptDialogEl = document.querySelector("#prompt-dialog");
const promptForm = document.querySelector("#prompt-form");
const promptTitle = document.querySelector("#prompt-title");
const promptMessage = document.querySelector("#prompt-message");
const promptInput = document.querySelector("#prompt-input");
const promptCancel = document.querySelector("#prompt-cancel");
const promptClose = document.querySelector("#prompt-close");
const promptConfirm = document.querySelector("#prompt-confirm");

let toastTimer;
let toastHideTimer;
let activePromptResolve;

export function showToast(message) {
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  toastElement.textContent = message;
  try {
    if (toastElement.showPopover && !toastElement.matches(":popover-open")) {
      toastElement.showPopover();
    }
  } catch {
    // Ignore unsupported popover state transitions.
  }
  toastElement.classList.add("visible");
  toastTimer = setTimeout(() => {
    toastElement.classList.remove("visible");
    toastHideTimer = setTimeout(() => {
      try {
        if (toastElement.hidePopover && toastElement.matches(":popover-open")) {
          toastElement.hidePopover();
        }
      } catch {
        // Ignore unsupported popover state transitions.
      }
    }, 220);
  }, 3600);
}

export function openModal(dialog) {
  if (!dialog || dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.show();
}

export function closeModal(dialog) {
  if (dialog?.open) dialog.close();
}

export function bindBackdropClose(dialog, onClose) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) onClose();
  });
}

function settlePrompt(value) {
  const resolve = activePromptResolve;
  activePromptResolve = undefined;
  closeModal(promptDialogEl);
  resolve?.(value);
}

promptForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!activePromptResolve) return;
  const value = promptInput.hidden ? true : promptInput.value;
  settlePrompt(value);
});

promptCancel.addEventListener("click", () => {
  if (activePromptResolve) settlePrompt(promptInput.hidden ? false : null);
});

promptClose.addEventListener("click", () => {
  if (activePromptResolve) settlePrompt(promptInput.hidden ? false : null);
});

promptDialogEl.addEventListener("cancel", (event) => {
  event.preventDefault();
  if (activePromptResolve) settlePrompt(promptInput.hidden ? false : null);
});

bindBackdropClose(promptDialogEl, () => {
  if (activePromptResolve) settlePrompt(promptInput.hidden ? false : null);
});

export function confirmDialog({
  title = "Confirm",
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
}) {
  if (activePromptResolve) settlePrompt(promptInput.hidden ? false : null);
  promptTitle.textContent = title;
  promptMessage.textContent = message;
  promptMessage.hidden = false;
  promptInput.hidden = true;
  promptInput.value = "";
  promptCancel.textContent = cancelLabel;
  promptConfirm.textContent = confirmLabel;
  promptConfirm.className = danger ? "primary-button danger-button" : "primary-button";
  openModal(promptDialogEl);
  requestAnimationFrame(() => (danger ? promptCancel : promptConfirm).focus());
  return new Promise((resolve) => {
    activePromptResolve = resolve;
  });
}

export function promptDialog({
  title = "Edit",
  message = "",
  initialValue = "",
  placeholder = "",
  confirmLabel = "Save",
  cancelLabel = "Cancel",
}) {
  if (activePromptResolve) settlePrompt(promptInput.hidden ? false : null);
  promptTitle.textContent = title;
  promptMessage.textContent = message;
  promptMessage.hidden = !message;
  promptInput.hidden = false;
  promptInput.value = initialValue;
  promptInput.placeholder = placeholder;
  promptCancel.textContent = cancelLabel;
  promptConfirm.textContent = confirmLabel;
  promptConfirm.className = "primary-button";
  openModal(promptDialogEl);
  requestAnimationFrame(() => {
    promptInput.focus();
    promptInput.select();
  });
  return new Promise((resolve) => {
    activePromptResolve = resolve;
  });
}
