/* VanIt toast notification (the small green message at the top of the screen).

   How to use it: add <script src="toast.js"></script> before the page script,
   then call showToast("Your message") from your JavaScript.

   The look of the toast is in style.css (.toast-vanit).
   It needs Bootstrap Icons for the check mark. */

(function () {
    var toast = null;
    var messageEl = null;
    var timer = null;

    // Builds the toast once, so pages don't need any toast HTML
    function build() {
        if (toast) return;

        toast = document.createElement("div");
        toast.className = "toast-vanit";
        toast.setAttribute("role", "status");
        toast.setAttribute("aria-live", "polite");

        var icon = document.createElement("i");
        icon.className = "bi bi-check-circle-fill";

        messageEl = document.createElement("span");

        toast.appendChild(icon);
        toast.appendChild(messageEl);
        document.body.appendChild(toast);
    }

    // Shows the toast, then hides it after `duration` milliseconds (default 3000)
    window.showToast = function (message, duration) {
        build();
        messageEl.textContent = message;
        toast.classList.add("show");

        clearTimeout(timer);
        timer = setTimeout(function () {
            toast.classList.remove("show");
        }, duration || 3000);
    };

})();
