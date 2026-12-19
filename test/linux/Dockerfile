# Linux test environment: official Thunderbird (x86-64; Mozilla ships no ARM Linux build) on a virtual X display
# (Xvfb + openbox) or a headless Wayland compositor (sway), with xdotool / wtype for real key presses.
# Marionette is relayed by socat from 127.0.0.1:2828 to 0.0.0.0:2900. See .context/testing-on-linux.md.
FROM --platform=linux/amd64 ubuntu:24.04
ARG TB_VERSION=148.0.1
ENV DEBIAN_FRONTEND=noninteractive LANG=en_US.UTF-8 TZ=UTC
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl xz-utils locales netcat-openbsd socat procps python3 \
      libgtk-3-0t64 libdbus-glib-1-2 libasound2t64 libx11-xcb1 libxtst6 libpci3 libegl1 libgl1-mesa-dri \
      xvfb openbox xdotool x11-utils \
      sway wtype \
      fonts-dejavu-core fonts-noto-core fonts-noto-cjk adwaita-icon-theme dbus-x11 \
  && sed -i 's/^# *en_US.UTF-8/en_US.UTF-8/' /etc/locale.gen && locale-gen \
  && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL "https://ftp.mozilla.org/pub/thunderbird/releases/${TB_VERSION}/linux-x86_64/en-US/thunderbird-${TB_VERSION}.tar.xz" \
      | tar -xJ -C /opt
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 2900
ENTRYPOINT ["/entrypoint.sh"]
