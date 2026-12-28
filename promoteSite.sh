#!/bin/bash
# Promote: takes what you have looked at on staging and makes it live.
# Run BY HAND. No git hook calls this.
#
#   /srv/httpstaging -> /srv/http           nginx docroot (content, no executables)
#   services/cgi/             -> /srv/cgi            CGI scripts run by fcgiwrap
#   public/gopher/dreamstation.systems/          -> /srv/gopher         gophernicus doc root
#   public/gemini/dreamstation.systems/          -> /srv/gemini         molly-brown doc root (Spartan too)
#   public/http/modernmotherfuckingwebsite.dreamstation.systems/ -> /srv/modernmotherfuckingwebsite  its own vhost
#   public/http/hansendiscountelectronics.com/ -> /srv/hansendiscountelectronics.com  its own vhost
#   public/http/chatgzipt.dreamstation.systems/ -> /srv/chatgzipt  its own vhost
#   services/status/    -> /usr/local/bin + units  the status page's other half
#   services/status/remote/ -> each PULL_HOSTS box, over SSH  the remote hosts' sampler
#   config/etc/nginx/           -> /etc/nginx          vhosts and snippets
#
# Web content comes from the staging tree so the live docroot matches what was
# previewed; everything else comes from the repo since it has no staging copy.
# Order matters: content, then the things that read it, then nginx last.
# Full rationale in githooks.txt and nginx.txt.
#
#   ./promoteSite.sh [--force]
#
# --force re-ships services/status/remote/ to every remote host even when its hash
# matches the last successful ship (see "remote stamp" below). Everything else here already
# compares against the live copy and is unaffected.
set -eu

ROOT="$(cd "$(dirname "$0")" && pwd)"
STAGING=/srv/httpstaging

FORCE=0
for arg in "$@"; do
	case "$arg" in
	--force) FORCE=1 ;;
	*)
		echo "usage: $0 [--force]" >&2
		exit 2
		;;
	esac
done

# Per-clone state, kept in .git so it is never committed. See githooks.txt,
# "promote stamps".
GITDIR="$(git -C "$ROOT" rev-parse --absolute-git-dir)"

# same <repo file> <installed file>: true if identical. Plain cmp, not sudo
# cmp: everything this compares against is world-readable, and ~50 sudo
# round trips were most of a no-op promote's runtime. Falls back to sudo for
# a target that exists but is not readable, so a tightened mode can never
# read as "changed" and trigger a needless install + restart every promote.
same() {
	if [ -e "$2" ] && [ ! -r "$2" ]; then
		sudo cmp -s "$1" "$2"
	else
		cmp -s "$1" "$2"
	fi
}

# Named lists, not an rsync: both destination dirs hold files this repo does
# not own. Adding a file here is the only way to deploy it. See nginx.txt.
NGINX_SITES=(
	000-default-catchall
	bare-ip
	chatgzipt.dreamstation.systems
	dreamstation.systems
	fortunes.dreamstation.systems
	grandexchange.dreamstation.systems
	modernmotherfuckingwebsite.dreamstation.systems
	modern-motherfucking-website.dreamstation.systems
	hansendiscountelectronics.com
	onion.dreamstation.systems
	openget.dreamstation.systems
	pool-ntp.tesla.com
	pool.ntp.org
	staging.dreamstation.systems
)
NGINX_CONFD=(
	charset.conf
	compression.conf
	csp.conf
	logFormat.conf
	mimeTypes.conf
	onionLocation.conf
	quicAltSvc.conf
	robotsTag.conf
	serverNamesHash.conf
)
NGINX_SNIPPETS=(
	accessLog.conf
	commonHeaders.conf
	dotEnv.conf
	feeds.conf
	fortuneCookie.conf
	miscStuff.conf
	onionLocation.conf
	pgpKey.conf
	robotsTag.conf
	securityTxt.conf
	statusCgi.conf
	teslaNotice.conf
	theme.conf
	wkd.conf
)

# config/etc/ mirrors real /etc paths, installed by name like the nginx lists: these
# dirs hold files this repo does not own, so a new file does nothing until
# listed. jail.local is DELIBERATELY absent — it carries ignoreip lines with a
# home IP and an institutional range, and this repo is public. See githooks.txt
# ("promote: the rest of the tree") and fail2ban.txt.
ETC_FILES=(
	default/gophernicus
	molly-brown/dreamstation.conf
	fail2ban/filter.d/gophernicus.conf
	fail2ban/filter.d/molly-brown.conf
	logrotate.d/gophernicus
)

# ------------------------------------------------------------- staging checks
#
# Refuses the two ways staging can lie to you. See githooks.txt.
if [ ! -d "$STAGING" ] || [ -z "$(ls -A "$STAGING" 2>/dev/null)" ]; then
	echo "ABORT: $STAGING is missing or empty — run ./stageSite.sh first." >&2
	echo "Promoting it would --delete the live site." >&2
	exit 1
fi

# Uncommitted edits to public/http/dreamstation.systems/ are not staged (the hook fires on commit),
# so what you previewed is the last commit, not your working tree. Asked of
# git rather than diffing the trees, since stageSite.sh's chown/chmod makes
# any tree-diff approach fight false positives. See githooks.txt.
dirty="$(git -C "$ROOT" status --porcelain -- public/http/dreamstation.systems 2>/dev/null || true)"
if [ -n "$dirty" ]; then
	echo "NOTE: public/http/dreamstation.systems/ has uncommitted changes. Staging is the last COMMIT," >&2
	echo "      so the following are NOT in it and will not go live:" >&2
	printf '%s\n' "$dirty" | sed 's/^/      /' >&2
	echo "      Commit (which re-stages), or run ./stageSite.sh by hand." >&2
	if [ ! -t 0 ]; then
		echo "ABORT: not a terminal, cannot ask. Nothing promoted." >&2
		exit 1
	fi
	printf 'Promote staging as it is anyway? [y/N] ' >&2
	read -r reply
	case "$reply" in
	[yY]*) ;;
	*)
		echo "Nothing promoted." >&2
		exit 1
		;;
	esac
fi

# --------------------------------------------------------------- syntax gates
#
# Repeated from stageSite.sh: a promote can happen at any distance from the
# commit that staged it, so this has to hold at the moment things go live.
if compgen -G "$ROOT/services/cgi/*.cgi" >/dev/null; then
	for f in "$ROOT"/services/cgi/*.cgi; do
		if ! perl -c "$f" >/dev/null 2>&1; then
			echo "ABORT: $(basename "$f") fails syntax check — nothing promoted." >&2
			perl -c "$f" || true # show the user why
			exit 1
		fi
	done
fi

# Every script under services/status/, including the half that runs on the remote hosts.
for f in "$ROOT"/services/status/*.sh "$ROOT"/services/status/remote/*.sh; do
	[ -f "$f" ] || continue
	if ! bash -n "$f" 2>/dev/null; then
		echo "ABORT: ${f#"$ROOT"/} fails syntax check — nothing promoted." >&2
		bash -n "$f" || true
		exit 1
	fi
done

# services/lawa/: the two Perl scripts behind /personal/lawa.html's live numbers.
for f in "$ROOT"/services/lawa/*.pl; do
	[ -f "$f" ] || continue
	if ! perl -c "$f" >/dev/null 2>&1; then
		echo "ABORT: ${f#"$ROOT"/} fails syntax check — nothing promoted." >&2
		perl -c "$f" || true
		exit 1
	fi
done

# config/etc/ gates. Unlike nginx there is no one `-t` for these, so each file gets
# the best offline check its own tool offers, BEFORE anything is installed.
# molly-brown is the one that really needs it: it has no config-test flag and
# no second instance, so a bad config is a genuine outage rather than a
# refused reload. See nginx.txt for why the nginx block cannot work this way.
if [ -d "$ROOT/config/etc" ]; then
	# /etc/default/gophernicus is a systemd EnvironmentFile: KEY=VALUE only.
	f="$ROOT/config/etc/default/gophernicus"
	if [ -f "$f" ] && grep -vE '^\s*(#|$)' "$f" | grep -qvE '^[A-Za-z_][A-Za-z0-9_]*='; then
		echo "ABORT: config/etc/default/gophernicus has a line that is not KEY=VALUE." >&2
		grep -vE '^\s*(#|$)' "$f" | grep -vE '^[A-Za-z_][A-Za-z0-9_]*=' | sed 's/^/      /' >&2
		exit 1
	fi

	# logrotate reads a config only if root owns it, so validate a root-owned
	# copy rather than the repo file. --debug parses and changes nothing.
	f="$ROOT/config/etc/logrotate.d/gophernicus"
	if [ -f "$f" ]; then
		lr_tmp="$(mktemp -d)"
		sudo install -m644 -o root -g root "$f" "$lr_tmp/lr"
		if sudo logrotate --debug "$lr_tmp/lr" 2>&1 | grep -qi '^error'; then
			echo "ABORT: config/etc/logrotate.d/gophernicus fails logrotate parsing." >&2
			sudo logrotate --debug "$lr_tmp/lr" 2>&1 | grep -i '^error' | sed 's/^/      /' >&2
			sudo rm -rf "$lr_tmp"
			exit 1
		fi
		sudo rm -rf "$lr_tmp"
	fi

	# molly-brown: run the real binary against the candidate config and check
	# HOW it fails. With the live instance holding :1965, a fully valid config
	# reaches "address already in use" (TOML parsed, keypair loaded, logs
	# opened). Requiring that exact message — not just a zero exit — is what
	# catches the ErrorLog="-" footgun, where errors go to a file named "-" and
	# a broken config fails silently. See gemini.txt CONFIG.
	f="$ROOT/config/etc/molly-brown/dreamstation.conf"
	if [ -f "$f" ] && command -v molly-brown >/dev/null 2>&1; then
		# Run it from a throwaway cwd, never the repo. An ErrorLog of "-" makes
		# molly create a file literally named "-" in the working directory, and
		# a validation step must not drop that into a git tree.
		#
		# The timeout is short and deliberate. If the service is DOWN and the
		# config is good, this probe genuinely binds :1965 and would sit there
		# serving; 3s caps how long a validation run can hold the real port.
		mb_tmp="$(mktemp -d)"
		mb_out="$(cd "$mb_tmp" && sudo timeout 3 molly-brown -c "$f" 2>&1 || true)"
		sudo rm -rf "$mb_tmp"
		if systemctl is-active --quiet molly-brown@dreamstation; then
			if ! printf '%s' "$mb_out" | grep -q 'address already in use'; then
				echo "ABORT: config/etc/molly-brown/dreamstation.conf did not validate." >&2
				echo "       Expected it to reach a bind conflict on the live port;" >&2
				echo "       got this instead:" >&2
				printf '%s\n' "${mb_out:-(no output — check for ErrorLog = \"-\")}" | sed 's/^/      /' >&2
				exit 1
			fi
		else
			# Service is down, so there is no port conflict to bump into and a
			# valid config would just start serving. Fall back to the weaker
			# check: it must at least not be a TOML parse error.
			if printf '%s' "$mb_out" | grep -q 'toml:'; then
				echo "ABORT: config/etc/molly-brown/dreamstation.conf fails to parse." >&2
				printf '%s\n' "$mb_out" | sed 's/^/      /' >&2
				exit 1
			fi
			echo "NOTE: molly-brown@dreamstation is not running, so its config got" >&2
			echo "      only a parse check, not the full startup check." >&2
		fi
	fi
fi

# -------------------------------------------------------------------- content
#
# /fortunes/ is not in the repo at all: it is live data written by
# services/cgi/fortunes.cgi (fortunes.dreamstation.systems). It is carved out of the
# --delete AND out of the chown/chmod below, since that CGI runs as www-data
# and needs write access there. Leading slash anchors it to the top level.
# See ~/configNotes/fortunes.txt.
sudo rsync -a --delete \
	--exclude '.well-known/acme-challenge/' \
	--exclude 'ntpstats.txt' \
	--exclude '/personal/lawa-data.html' \
	--exclude '/personal/lawa-data.tok.html' \
	--exclude '/personal/lawa-box.html' \
	--exclude '/personal/lawa-box.tok.html' \
	--exclude '/fortunes/' \
	"$STAGING/" /srv/http/

# Match the rest of the served tree: root-owned, world-readable.
sudo find /srv/http -path /srv/http/fortunes -prune -o -exec chown root:root {} +
sudo find /srv/http -path /srv/http/fortunes -prune -o -exec chmod u=rwX,go=rX {} +

echo "Promoted $STAGING → /srv/http"

# ------------------------------------------------------------------------ cgi
if [ -d "$ROOT/services/cgi" ]; then
	sudo mkdir -p /srv/cgi
	sudo rsync -a --delete "$ROOT/services/cgi/" /srv/cgi/

	# Same posture as the docroot, except the execute bit must survive:
	# capital X keeps it only where it already exists, so scripts committed
	# 755 stay runnable and any stray data file does not become executable.
	sudo chown -R root:root /srv/cgi/
	sudo chmod -R u=rwX,go=rX /srv/cgi/

	echo "Promoted services/cgi/ → /srv/cgi"
fi

# ------------------------------------------------------------- gopher, gemini
#
# The two retro doc roots. Promote-only, no restart (both servers read from
# disk per request). Three carve-outs from --delete — ge/ (OpenGET's generated,
# gitignored frontend), ntpstats.* (written by ntpstatsgen.timer) and lawa.*
# (written by lawaPage.timer, see lawa.txt) — and robin:robin ownership so the
# content stays sudo-free to edit. Full rationale in githooks.txt, "promote:
# the rest of the tree"; see also gophernicus.txt and gemini.txt.
promote_retro() { # <repo subdir> <doc root> <generated file to protect>...
	local sub="$1" dest="$2"
	shift 2
	[ -d "$ROOT/$sub" ] || return 0
	local excludes=(--exclude 'ge/')
	local g
	for g in "$@"; do excludes+=(--exclude "/$g"); done
	sudo rsync -a --delete \
		--chmod=D755,F644 \
		"${excludes[@]}" \
		"$ROOT/$sub/" "$dest/"
	echo "Promoted $sub/ → $dest"
}

promote_retro public/gopher/dreamstation.systems /srv/gopher ntpstats.txt lawa.txt tok/lawa.txt
promote_retro public/gemini/dreamstation.systems /srv/gemini ntpstats.gmi lawa.gmi tok/lawa.gmi

# ------------------------------------------------- modernmotherfuckingwebsite
#
# One static page and its OpenGraph image, served by its own vhost
# (config/etc/nginx/sites-available/modernmotherfuckingwebsite.dreamstation.systems).
# Straight from the repo like the retro roots — it has no staging copy — but
# root-owned like /srv/http, since nothing writes there at runtime.
if [ -d "$ROOT/public/http/modernmotherfuckingwebsite.dreamstation.systems" ]; then
	sudo rsync -a --delete \
		--chown=root:root --chmod=D755,F644 \
		"$ROOT/public/http/modernmotherfuckingwebsite.dreamstation.systems/" /srv/modernmotherfuckingwebsite/
	echo "Promoted public/http/modernmotherfuckingwebsite.dreamstation.systems/ → /srv/modernmotherfuckingwebsite"
fi

# ------------------------------------------------- hansendiscountelectronics.com
#
# A small static storefront, served by its own vhost
# (config/etc/nginx/sites-available/hansendiscountelectronics.com). Same deal as
# modernmotherfuckingwebsite above.
if [ -d "$ROOT/public/http/hansendiscountelectronics.com" ]; then
	sudo rsync -a --delete \
		--chown=root:root --chmod=D755,F644 \
		"$ROOT/public/http/hansendiscountelectronics.com/" /srv/hansendiscountelectronics.com/
	echo "Promoted public/http/hansendiscountelectronics.com/ → /srv/hansendiscountelectronics.com"
fi

# ------------------------------------------------- chatgzipt.dreamstation.systems
#
# The static ChatGZIPT app (wasm + corpora + js), served by its own vhost
# (config/etc/nginx/sites-available/chatgzipt.dreamstation.systems). Same deal as
# modernmotherfuckingwebsite above.
if [ -d "$ROOT/public/http/chatgzipt.dreamstation.systems" ]; then
	sudo rsync -a --delete \
		--chown=root:root --chmod=D755,F644 \
		"$ROOT/public/http/chatgzipt.dreamstation.systems/" /srv/chatgzipt/
	echo "Promoted public/http/chatgzipt.dreamstation.systems/ → /srv/chatgzipt"
fi

# --------------------------------------------------------------- statusSample
#
# The other half of the status page (see status.txt); deployed alongside the
# CGI so the two never drift apart. Restarting the timer is safe and cheap.
if [ -d "$ROOT/services/status" ]; then
	sample_changed=0
	units_changed=0

	if ! same "$ROOT/services/status/statusSample.sh" /usr/local/bin/statusSample.sh; then
		sudo install -m755 -o root -g root \
			"$ROOT/services/status/statusSample.sh" /usr/local/bin/statusSample.sh
		sample_changed=1
	fi

	for u in statusSample.service statusSample.timer; do
		if ! same "$ROOT/services/status/$u" "/etc/systemd/system/$u"; then
			sudo install -m644 -o root -g root \
				"$ROOT/services/status/$u" "/etc/systemd/system/$u"
			units_changed=1
		fi
	done

	if [ "$units_changed" = 1 ]; then
		sudo systemctl daemon-reload
	fi
	if [ "$sample_changed" = 1 ] || [ "$units_changed" = 1 ]; then
		sudo systemctl restart statusSample.timer
		echo "Promoted services/status/ → /usr/local/bin + systemd (timer restarted)"
	fi

	# ---- the remote hosts (PULL_HOSTS). Two halves; see status.txt.
	#
	# A host is added by: a line here, a line in statusPull.tmpfiles.conf,
	# its pinned key in ~statuspull/.ssh/known_hosts (one-time, by hand), and
	# a section in status.cgi's @REMOTES. ntpstatsgen has its own list.
	#
	# stadium (an edge router) deliberately does NOT accept this box's robin
	# key, so the ship below cannot reach it: after a change to
	# services/status/remote/ it warns, and the directory has to be installed
	# from thecomicshop instead (configNotes/stadium.txt). The pull itself
	# only needs the statuspull key and works normally.
	PULL_HOSTS="starport thecomicshop mindcrash stadium"

	# Here: statusPull@<host>, which fetches each host's figures over SSH once
	# a minute. The statuspull user, its key and its pinned known_hosts are
	# one-time setup and deliberately NOT created here — see status.txt.
	pull_changed=0
	if ! same "$ROOT/services/status/statusPull.sh" /usr/local/bin/statusPull.sh; then
		sudo install -m755 -o root -g root \
			"$ROOT/services/status/statusPull.sh" /usr/local/bin/statusPull.sh
		pull_changed=1
	fi
	if ! same "$ROOT/services/status/statusPull.tmpfiles.conf" /etc/tmpfiles.d/statusPull.conf; then
		sudo install -m644 -o root -g root \
			"$ROOT/services/status/statusPull.tmpfiles.conf" /etc/tmpfiles.d/statusPull.conf
		sudo systemd-tmpfiles --create /etc/tmpfiles.d/statusPull.conf
		pull_changed=1
	fi
	pull_units=0
	for u in statusPull@.service statusPull@.timer; do
		if ! same "$ROOT/services/status/$u" "/etc/systemd/system/$u"; then
			sudo install -m644 -o root -g root \
				"$ROOT/services/status/$u" "/etc/systemd/system/$u"
			pull_units=1
		fi
	done
	# Before 2026-11-11 there was one non-template statusPull.{service,timer}
	# for starport alone. Retire it, or it would pull starport a second time
	# and fail every run (its script now insists on a host argument).
	if [ -e /etc/systemd/system/statusPull.timer ] || [ -e /etc/systemd/system/statusPull.service ]; then
		sudo systemctl disable --now --quiet statusPull.timer 2>/dev/null || true
		sudo rm -f /etc/systemd/system/statusPull.timer /etc/systemd/system/statusPull.service
		pull_units=1
	fi
	[ "$pull_units" = 1 ] && sudo systemctl daemon-reload
	for h in $PULL_HOSTS; do
		if [ "$pull_changed" = 1 ] || [ "$pull_units" = 1 ] ||
			! systemctl is-enabled --quiet "statusPull@$h.timer"; then
			sudo systemctl enable --quiet "statusPull@$h.timer"
			sudo systemctl restart "statusPull@$h.timer"
			echo "Promoted services/status/statusPull → statusPull@$h (timer restarted)"
		fi
	done

	# There: the sampler, shipped over robin's SSH to every host and installed
	# by its own idempotent install.sh, which prints only when it changed
	# something. The same directory goes to every host; nothing in it is
	# host-specific.
	#
	# A FAILURE HERE WARNS AND CARRIES ON. A remote host being unreachable must
	# not stop a promote of this box's website; the page reports that host as
	# unknown on its own if the sampler there is really broken.
	#
	# REMOTE STAMP: the ssh round trip is ~1.2s per host, so each host is
	# skipped when the directory hashes (names, modes, contents) the same as
	# at that host's last SUCCESSFUL ship. The stamp is per host and only
	# written on success, so a failed ship is retried by the next promote. It
	# cannot see drift made on the host itself; --force ships regardless.
	if [ -d "$ROOT/services/status/remote" ]; then
		rm_hash="$(cd "$ROOT/services/status/remote" &&
			find . -type f -printf '%P %m\n' | LC_ALL=C sort &&
			find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum)"
		rm_hash="$(printf '%s' "$rm_hash" | sha256sum | cut -d' ' -f1)"
		for h in $PULL_HOSTS; do
			rm_stamp="$GITDIR/promote-$h.sha256"
			if [ "$FORCE" = 0 ] && [ "$(cat "$rm_stamp" 2>/dev/null)" = "$rm_hash" ]; then
				continue # unchanged since the last successful ship
			fi
			if tar -C "$ROOT/services/status/remote" -cf - . |
				ssh -o BatchMode=yes -o ConnectTimeout=8 "robin@$h.dreamstation.systems" \
					'rm -rf ~/.statusSample.deploy && mkdir ~/.statusSample.deploy &&
					 tar -C ~/.statusSample.deploy -xf - &&
					 sudo bash ~/.statusSample.deploy/install.sh'; then
				printf '%s\n' "$rm_hash" >"$rm_stamp"
			else
				echo "WARNING: could not deploy services/status/remote to $h — skipped." >&2
			fi
		done
	fi
fi

# ------------------------------------------------------------------- lawaPage
#
# The live numbers on /personal/lawa.html (and gemini/gopher lawa.*): a timer
# that pulls lawa's finished analysis from starport and renders it. The
# `lawapull` user, its key and its pinned known_hosts are one-time setup and
# deliberately NOT created here (secrets/identity; this repo is public) — see
# ~/configNotes/lawa.txt, "The public page". Without that user the timer is
# installed but every run fails harmlessly and the page shows its stub.
if [ -d "$ROOT/services/lawa" ]; then
	lp_changed=0
	for s in lawaPage.pl lawaPublish.pl; do
		if ! same "$ROOT/services/lawa/$s" "/usr/local/bin/$s"; then
			sudo install -m755 -o root -g root "$ROOT/services/lawa/$s" "/usr/local/bin/$s"
			lp_changed=1
		fi
	done
	lp_units=0
	for u in lawaPage.service lawaPage.timer; do
		if ! same "$ROOT/services/lawa/$u" "/etc/systemd/system/$u"; then
			sudo install -m644 -o root -g root "$ROOT/services/lawa/$u" "/etc/systemd/system/$u"
			lp_units=1
		fi
	done
	[ "$lp_units" = 1 ] && sudo systemctl daemon-reload
	if [ "$lp_changed" = 1 ] || [ "$lp_units" = 1 ]; then
		sudo systemctl enable --quiet lawaPage.timer
		sudo systemctl restart lawaPage.timer
		# Render now rather than in five minutes. A failure here (starport
		# down) must not stop a promote: the page says its numbers are old.
		sudo systemctl start lawaPage.service || echo "WARNING: first lawaPage run failed — see journalctl -u lawaPage" >&2
		echo "Promoted services/lawa/ → /usr/local/bin + systemd (timer restarted)"
	fi
fi

# ---------------------------------------------------------------------- nginx
#
# Unlike everything above, nginx config can't be syntax-checked before it's
# installed, so the sequence here is install -> `nginx -t` -> roll back on
# failure. A pre-existing failure is reported and skipped, not "fixed". See
# nginx.txt.
if [ -d "$ROOT/config/etc/nginx" ]; then
	if ! sudo nginx -t >/dev/null 2>&1; then
		echo "SKIP: /etc/nginx is already failing nginx -t before this promote touched it." >&2
		sudo nginx -t || true
		echo "SKIP: fix that first, then re-run $0. Content above IS live." >&2
		exit 1
	fi

	backup="$(mktemp -d)"
	trap 'rm -rf "$backup"' EXIT
	nginx_changed=0

	install_managed() { # <repo subdir> <etc subdir> <file>...
		local sub="$1" dest="$2" f
		shift 2
		mkdir -p "$backup/$dest"
		for f in "$@"; do
			if ! same "$ROOT/config/etc/nginx/$sub/$f" "/etc/nginx/$dest/$f"; then
				if [ -f "/etc/nginx/$dest/$f" ]; then
					sudo cp -p "/etc/nginx/$dest/$f" "$backup/$dest/$f"
				else
					# Absent upstream: record that, so a rollback removes
					# it rather than leaving a half-applied new vhost.
					touch "$backup/$dest/$f.ABSENT"
				fi
				sudo install -m644 -o root -g root \
					"$ROOT/config/etc/nginx/$sub/$f" "/etc/nginx/$dest/$f"
				nginx_changed=1
			fi
		done
	}

	rollback() {
		local dest f
		for dest in conf.d sites-available snippets; do
			[ -d "$backup/$dest" ] || continue
			for f in "$backup/$dest"/*; do
				[ -e "$f" ] || continue
				case "$f" in
				*.ABSENT) sudo rm -f "/etc/nginx/$dest/$(basename "${f%.ABSENT}")" ;;
				*) sudo cp -p "$f" "/etc/nginx/$dest/$(basename "$f")" ;;
				esac
			done
		done
	}

	# conf.d first: it defines the log_format that the snippets below refer to,
	# and nginx resolves a format name only if it was defined earlier in the
	# parse. Install order does not set parse order (nginx.conf's includes do,
	# and conf.d/* comes before sites-enabled/* there), but keeping the two in
	# the same order means one less thing to reason about.
	install_managed conf.d conf.d "${NGINX_CONFD[@]}"
	install_managed sites-available sites-available "${NGINX_SITES[@]}"
	install_managed snippets snippets "${NGINX_SNIPPETS[@]}"

	if [ "$nginx_changed" = 1 ]; then
		if sudo nginx -t >/dev/null 2>&1; then
			sudo systemctl reload nginx
			echo "Promoted config/etc/nginx/ → /etc/nginx (reloaded)"
		else
			echo "ABORT: new nginx config fails nginx -t — rolling back." >&2
			sudo nginx -t || true # show the user why
			rollback
			if sudo nginx -t >/dev/null 2>&1; then
				echo "Rolled back; /etc/nginx is as it was and nginx was never reloaded." >&2
			else
				echo "ROLLBACK ALSO FAILS nginx -t. /etc/nginx needs a human." >&2
			fi
			exit 1
		fi
	fi
fi

# ----------------------------------------------------------------------- config/etc/
#
# Single files across five /etc locations, all gated offline earlier. Remaining
# risk here is behavioural, not syntactic, so each service is restarted, PROBED
# over its own protocol, and rolled back if the probe fails. molly-brown's
# probe can only run post-restart (no config test, no second instance), so a
# bad config costs seconds of downtime. See githooks.txt, "promote: the rest
# of the tree".
if [ -d "$ROOT/config/etc" ]; then
	etc_backup="$(mktemp -d)"
	# Keeps the nginx block's backup dir in the trap too — a bare `trap ... EXIT`
	# here would REPLACE that handler and leak it.
	trap 'sudo rm -rf "$etc_backup" ${backup:+"$backup"}' EXIT
	etc_changed=()

	for rel in "${ETC_FILES[@]}"; do
		src="$ROOT/config/etc/$rel"
		if [ ! -f "$src" ]; then
			echo "ABORT: config/etc/$rel is in ETC_FILES but missing from the repo." >&2
			exit 1
		fi
		if ! same "$src" "/etc/$rel"; then
			sudo mkdir -p "$etc_backup/$(dirname "$rel")"
			if sudo test -f "/etc/$rel"; then
				sudo cp -p "/etc/$rel" "$etc_backup/$rel"
			else
				# Absent upstream: record it, so a rollback removes the file
				# rather than leaving a half-applied config behind.
				sudo touch "$etc_backup/$rel.ABSENT"
			fi
			sudo install -D -m644 -o root -g root "$src" "/etc/$rel"
			etc_changed+=("$rel")
		fi
	done

	etc_did_change() { # <rel>
		local rel
		for rel in ${etc_changed[@]+"${etc_changed[@]}"}; do
			[ "$rel" = "$1" ] && return 0
		done
		return 1
	}

	etc_restore() { # <rel>...
		local rel
		for rel in "$@"; do
			if sudo test -f "$etc_backup/$rel.ABSENT"; then
				sudo rm -f "/etc/$rel"
			elif sudo test -f "$etc_backup/$rel"; then
				sudo cp -p "$etc_backup/$rel" "/etc/$rel"
			fi
		done
	}

	# Probes retry briefly: a restarted daemon is not always listening the
	# instant systemctl returns.
	probe_gopher() {
		local i
		for i in 1 2 3 4 5 6 7 8 9 10; do
			if printf '\r\n' | timeout 5 nc -w 3 localhost 70 2>/dev/null | grep -q .; then
				return 0
			fi
			sleep 0.3
		done
		return 1
	}

	probe_gemini() {
		local i
		for i in 1 2 3 4 5 6 7 8 9 10; do
			if printf 'gemini://dreamstation.systems/\r\n' |
				timeout 10 openssl s_client -quiet \
					-connect localhost:1965 -servername dreamstation.systems 2>/dev/null |
				head -1 | grep -q '^20 '; then
				return 0
			fi
			sleep 0.3
		done
		return 1
	}

	# -- gophernicus: socket-activated, so only the socket unit is restarted.
	if etc_did_change default/gophernicus; then
		sudo systemctl restart gophernicus.socket
		if probe_gopher; then
			echo "Promoted config/etc/default/gophernicus (gophernicus.socket restarted)"
		else
			echo "ABORT: gopher :70 stopped answering after the config change —" >&2
			echo "       rolling back and restarting." >&2
			etc_restore default/gophernicus
			sudo systemctl restart gophernicus.socket
			probe_gopher && echo "Rolled back; :70 is answering again." >&2 ||
				echo "ROLLBACK ALSO FAILS. gophernicus needs a human." >&2
			exit 1
		fi
	fi

	# -- molly-brown: a real restart, and the capsule is down while it happens.
	if etc_did_change molly-brown/dreamstation.conf; then
		sudo systemctl restart molly-brown@dreamstation
		if probe_gemini; then
			echo "Promoted config/etc/molly-brown/dreamstation.conf (molly-brown@dreamstation restarted)"
		else
			echo "ABORT: gemini :1965 did not come back after the config change —" >&2
			echo "       rolling back and restarting." >&2
			etc_restore molly-brown/dreamstation.conf
			sudo systemctl restart molly-brown@dreamstation
			probe_gemini && echo "Rolled back; :1965 is answering again." >&2 ||
				echo "ROLLBACK ALSO FAILS. molly-brown needs a human." >&2
			exit 1
		fi
	fi

	# -- fail2ban: the filters cannot be checked standalone because jail.local
	# is what references them (and jail.local is deliberately not in this repo).
	# So this one keeps the nginx order: install, then test the whole config.
	if etc_did_change fail2ban/filter.d/gophernicus.conf ||
		etc_did_change fail2ban/filter.d/molly-brown.conf; then
		if sudo fail2ban-client --test >/dev/null 2>&1; then
			sudo systemctl reload fail2ban
			echo "Promoted config/etc/fail2ban/filter.d/* (fail2ban reloaded)"
		else
			echo "ABORT: fail2ban-client --test fails with the new filters — rolling back." >&2
			sudo fail2ban-client --test 2>&1 | tail -5 | sed 's/^/      /' >&2
			etc_restore fail2ban/filter.d/gophernicus.conf fail2ban/filter.d/molly-brown.conf
			sudo fail2ban-client --test >/dev/null 2>&1 &&
				echo "Rolled back; fail2ban config is valid again (not reloaded)." >&2 ||
				echo "ROLLBACK ALSO FAILS fail2ban-client --test. Needs a human." >&2
			exit 1
		fi
	fi

	# -- logrotate: nothing runs it on our behalf and nothing needs reloading;
	# the parse gate above is the whole check.
	if etc_did_change logrotate.d/gophernicus; then
		echo "Promoted config/etc/logrotate.d/gophernicus"
	fi
fi

# ------------------------------------------------------------ promote stamp
#
# Reached only if everything above succeeded. Records the commit that is now
# live, which dangerouslyDeployImmediately.sh compares against to skip a
# no-op promote. Written only from a CLEAN tree: the docroots, services/ and config/
# come from the working tree, so a dirty promote is not "HEAD" and must not claim
# to be — otherwise reverting those edits would leave a clean tree, a matching
# stamp, and uncommitted bytes live. See githooks.txt, "promote stamps".
if [ -z "$(git -C "$ROOT" status --porcelain 2>/dev/null)" ]; then
	git -C "$ROOT" rev-parse HEAD >"$GITDIR/promote-last"
else
	rm -f "$GITDIR/promote-last"
fi
