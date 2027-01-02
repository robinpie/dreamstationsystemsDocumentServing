<!DOCTYPE html>
<html lang="{{lang}}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{{page_title}}</title>
  <meta name="description" content="{{description}}">
  <meta name="author" content="robin">
  <link rel="canonical" href="{{canonical}}">
{{?alternates}}  {{indent:alternates}}
{{/alternates}}
  <meta name="robots" content="{{robots}}">

  <!-- Follows the server-selected theme: nginx maps $theme to a colour and
       SSI stamps it in, the same way the stylesheet above it is chosen. Four
       of the five themes are fixed-appearance, so their two values are equal
       on purpose; only `plain` (browser defaults) really differs. The maps
       are in config/etc/nginx/sites-available/dreamstation.systems. -->
  <meta name="theme-color" content="<!--# echo var="theme_color_light" -->" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="<!--# echo var="theme_color_dark" -->" media="(prefers-color-scheme: dark)">

  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">

  <!-- Feed autodiscovery. Both files are generated from the post list in
       blog.html by tools/assetsBuild/makeFeed.py; see feeds.txt. -->
  <link rel="alternate" type="application/atom+xml" title="robin’s blog (Atom)" href="/personal/feed.xml">
  <link rel="alternate" type="application/rss+xml" title="robin’s blog (RSS)" href="/personal/rss.xml">

  <meta property="og:type" content="website">
  <meta property="og:title" content="{{page_title}}">
  <meta property="og:description" content="{{description}}">
  <meta property="og:url" content="{{canonical}}">
  <meta property="og:site_name" content="robin’s page">
  <meta property="og:locale" content="{{og_locale}}">
  <meta name="twitter:card" content="summary">

{{?original}}  <!-- JSON-LD. Every claim here mirrors something stated in the body below.

       This graph is one PART of the site-wide graph rooted at
       /professional/index.html, joined by @id: #robin, #website and the
       project nodes are the same subjects, not copies of them. So a node
       defined in full elsewhere appears here with IDENTITY ONLY (@type, @id,
       name, url) — enough for a consumer that only ever sees this page, and
       no second copy of a description to drift out of step. Descriptive
       properties live in exactly one document per node.

       Do not add a "@type": "WebSite" node here: datestampHook.pl stamps
       dateModified into the first one it finds, and that node belongs to
       /professional/index.html. -->
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": "https://dreamstation.systems/personal/",
        "url": "https://dreamstation.systems/personal/",
        "name": "robin’s page",
        "description": "robin’s personal site: a blog, the services this box runs on the small and old internet protocols, and the programming projects behind them.",
        "inLanguage": "en",
        "isPartOf": { "@id": "https://dreamstation.systems/#website" },
        "about": { "@id": "https://dreamstation.systems/professional/#robin" },
        "author": { "@id": "https://dreamstation.systems/professional/#robin" },
        "mentions": [
          { "@id": "https://dreamstation.systems/personal/blog.html#blog" },
          { "@id": "https://dreamstation.systems/#ntp" },
          { "@id": "https://grandexchange.dreamstation.systems/#openget" },
          { "@id": "https://github.com/robinpie/ath#ath" },
          { "@id": "https://github.com/robinpie/viewpoint#viewpoint" },
          { "@id": "https://github.com/robinpie/fontliberator#fontliberator" },
          { "@id": "https://github.com/robinpie/xcaca#xcaca" },
          { "@id": "https://github.com/robinpie/.hsp-to-web#hsp" },
          { "@id": "https://github.com/OboeLang/oboe#oboe" }
        ],
        "relatedLink": [
          "https://nnycap.neocities.org/",
          "https://sushii64.com/",
          "https://fervor.diy/"
        ]
      },
      {
        "@type": "Blog",
        "@id": "https://dreamstation.systems/personal/blog.html#blog",
        "name": "robin’s blog",
        "url": "https://dreamstation.systems/personal/blog.html"
      },
      {
        "@type": "Service",
        "@id": "https://dreamstation.systems/#ntp",
        "name": "dreamstation.systems public NTP and NTS server"
      },
      {
        "@type": "WebApplication",
        "@id": "https://grandexchange.dreamstation.systems/#openget",
        "name": "OpenGET",
        "url": "https://grandexchange.dreamstation.systems"
      },
      {
        "@type": "SoftwareSourceCode",
        "@id": "https://github.com/robinpie/ath#ath",
        "name": "!~ATH",
        "url": "https://github.com/robinpie/ath"
      },
      {
        "@type": "SoftwareSourceCode",
        "@id": "https://github.com/robinpie/viewpoint#viewpoint",
        "name": "viewpoint",
        "url": "https://github.com/robinpie/viewpoint"
      },
      {
        "@type": "SoftwareSourceCode",
        "@id": "https://github.com/robinpie/xcaca#xcaca",
        "name": "xcaca",
        "url": "https://github.com/robinpie/xcaca"
      },
      {
        "@type": "SoftwareSourceCode",
        "@id": "https://github.com/robinpie/.hsp-to-web#hsp",
        "name": "Hypnospace Outlaw page converter",
        "url": "https://github.com/robinpie/.hsp-to-web"
      },
      {
        "@type": "SoftwareSourceCode",
        "@id": "https://github.com/OboeLang/oboe#oboe",
        "name": "Oboe",
        "url": "https://github.com/OboeLang/oboe"
      },
      {
        "@type": "SoftwareSourceCode",
        "@id": "https://github.com/robinpie/fontliberator#fontliberator",
        "name": "fontliberator",
        "url": "https://github.com/robinpie/fontliberator",
        "codeRepository": "https://github.com/robinpie/fontliberator",
        "description": "A fully automatic font clean‐room reimplementor.",
        "author": { "@id": "https://dreamstation.systems/professional/#robin" }
      }
    ]
  }
  </script>
{{/original}}
  <link rel="stylesheet" href="base.css">
  <link rel="stylesheet" href="themes/<!--# echo var="theme" -->.css">
</head>
<body>
  <!-- FIRST thing in the document, so it is the first tab stop under every
       theme. It used to live in chrome/top.html, which meant it existed only
       under ubuntu804 and the other four themes shipped no skip link at all —
       while the accessibilitySummary on the #website node in
       /professional/index.html claims one for the whole site. Being here it
       also precedes the chrome include below, so it stays ahead of the
       desktop's six menus and the nav row.

       base.css holds it off-screen until focus; ubuntu804.css restyles it to
       match the desktop. Geometry is unchanged by the move: it is absolutely
       positioned against the initial containing block either way, since
       neither .desktop nor body is positioned. -->
  <a class="skip" href="#content">{{s_skip}}</a>
  <!-- The ubuntu804 theme wraps this page in a picture of an Ubuntu 8.04
       desktop. The chrome is three fragments under chrome/, pulled in by
       nginx; every other theme expands these to nothing. chrome/top.html
       explains the split, and why the title and path are handed in by hand. -->
<!--# if expr="$theme = ubuntu804" --><!--# set var="wtitle" value="robin’s page" --><!--# set var="path" value="$document_uri" --><!--# include virtual="/personal/chrome/top.html" --><!--# endif -->
  <header class="site-header">
    <nav class="site-nav">
      <a href="{{nav_home}}">{{s_home}}</a>
      <a href="{{nav_blog}}">{{s_blog}}</a>
      <a href="/professional">{{s_professional}}</a>
      <a href="https://grandexchange.dreamstation.systems">{{s_openget}}</a>
      <a href="https://pingplace.dreamstation.systems/">{{s_pingplace}}</a>
      <a href="https://hallucinagent.dreamstation.systems/">{{s_hallucinagent}}</a>
      <a href="stihtfotwnetg.html">{{s_stihtfotwnetg}}</a>

    </nav>
    <div id="theme-switcher" class="theme-switcher">
{{?langswitch}}      <!-- Language switcher. Only on a page that exists in more than one
           language, and only listing the languages it exists in. A plain GET
           form like the two after it; see lang_vars in triptych.pl. -->
      {{indent:langswitch}}
{{/langswitch}}      <!-- Protocol switcher: the same page over HTTP, HTTPS or the onion
           service. Also a plain GET form with no JavaScript; nginx answers it
           with a redirect (the /personal/proto/ location in
           config/etc/nginx/snippets/theme.conf). The hidden field carries the current
           theme across, since the cookie does not follow to another origin. -->
      <form method="get" action="/personal/proto<!--# echo var="document_uri" -->">
        <input type="hidden" name="theme" value="<!--# echo var="theme" -->">
        <select name="to" aria-label="{{s_protocol}}">
          <option value="https"<!--# if expr="$proto_now = https" --> selected<!--# endif -->>HTTPS</option>
          <option value="http"<!--# if expr="$proto_now = http" --> selected<!--# endif -->>HTTP</option>
          <option value="onion"<!--# if expr="$proto_now = onion" --> selected<!--# endif -->>.onion (Tor)</option>
        </select>
        <button type="submit">{{s_go}}</button>
      </form>
      <!-- A GET form, so switching themes is a plain form submission to
           ?theme=<id> and needs no JavaScript. nginx reads the parameter and
           SSI stamps the choice back in below - see config/etc/nginx/snippets/theme.conf. -->
      <form method="get">
        <select name="theme" aria-label="{{s_theme}}">
          <option value="gtk2"<!--# if expr="$theme = gtk2" --> selected<!--# endif -->>GTK2</option>
          <option value="motif"<!--# if expr="$theme = motif" --> selected<!--# endif -->>Motif</option>
          <option value="skeuslop"<!--# if expr="$theme = skeuslop" --> selected<!--# endif -->>skeuslop</option>
          <option value="ubuntu804"<!--# if expr="$theme = ubuntu804" --> selected<!--# endif -->>Ubuntu 8.04</option>
          <option value="plain"<!--# if expr="$theme = plain" --> selected<!--# endif -->>Plain</option>
        </select>
        <button type="submit">{{s_apply}}</button>
      </form>
      <!-- Christmas lights off-switch. Not a form: the themes hide the bulbs
           with :root:has(#xmas-lights:not(:checked)), so it is CSS only and
           lasts until you leave the page. Unticked by default: lights off. plain has no lights, so no box. -->
<!--# if expr="$theme != plain" -->      <label class="xmas-toggle"><input type="checkbox" id="xmas-lights"> {{s_lights}}</label>
<!--# endif -->    </div>
  </header>
<!--# if expr="$theme = ubuntu804" --><!--# include virtual="/personal/chrome/mid.html" --><!--# endif -->

  <main id="content">
    <!-- Server vitals box: the same status.cgi fragment as the corner of
         /professional/, via the same internal /professional/status-box
         location (config/etc/nginx/snippets/statusCgi.conf). Floated to the top right of
         <main> by base.css; each theme dresses it. See ~/configNotes/status.txt.
         stub="nobox": when the include fails (fcgiwrap down, or staging, which
         has no such location) this expands to nothing. ssi_silent_errors alone
         would NOT do that: nginx would embed its whole 404/502 error page. -->
    <!--# block name="nobox" --><!--# endblock --><!--# include virtual="/professional/status-box{{lang_sfx}}" stub="nobox" -->
    <!-- lawa, the web crawler on starport: a fragment lawaPage.timer rewrites
         every 5 minutes (services/lawa/lawaPage.pl, box()). Stacks under the box
         above (clear:right in base.css). Absent file -> stub -> nothing. -->
    <!--# block name="nolawa" --><!--# endblock --><!--# include virtual="/personal/lawa-box{{lang_sfx}}.html" stub="nolawa" -->
    {{indent:body}}

  </main>
  <footer>
    <ul class="badges">
    {{badges}}
    </ul>
    </footer>
<!--# if expr="$theme = ubuntu804" --><!--# include virtual="/personal/chrome/bottom.html" --><!--# endif -->
</body>
</html>
<a href="https://en.scratch-wiki.info/wiki/Semicolon_Glitch">;</a> <!--- intentional easter egg (doNotRemoveCommentInDeploy) --->