#!/bin/sh
set -eu

if [ -z "${PULSECHAT_BACKEND_HOST:-}" ]; then
    exit 0
fi

: "${PORT:?Set the Railway HTTP target port}"
PULSECHAT_DNS_RESOLVERS=$(awk '
    $1 == "nameserver" && $2 ~ /^[0-9A-Fa-f:.]+$/ {
        printf "%s%s", (count++ ? " " : ""), ($2 ~ /:/ ? "[" $2 "]" : $2)
    }
' /etc/resolv.conf)
: "${PULSECHAT_DNS_RESOLVERS:?No DNS nameserver found}"
export PULSECHAT_DNS_RESOLVERS

envsubst '${PORT} ${PULSECHAT_BACKEND_HOST} ${PULSECHAT_DNS_RESOLVERS}' \
    < /etc/nginx/pulsechat/railway.conf.template > /etc/nginx/conf.d/default.conf
