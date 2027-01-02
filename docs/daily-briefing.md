# U1 daily briefing subscriptions
Companion → Notifications & activity → Daily briefing controls the local 11 am
Australia/Melbourne digest. Enable only the categories and saved projects or
bots you want. Creating a project or bot offers, but does not activate,
a briefing subscription. The local server must be running or reopened the
same day after 11 am.

GitHub is optional and disabled by default. This implementation does not reuse
generic connector or CLI credentials. Use the password-style connection field in Companion to save a dedicated **fine-grained, read-only GitHub token for repository metadata** in U1’s local credential store, which uses the Keychain when available on an installed Mac. A local administrator may instead supply `U1_BRIEFING_GITHUB_TOKEN` in the server environment. Limit the token
to exactly the repositories you authorize. Never paste it into U1 chat,
settings JSON, or a committed file. Enable the GitHub category in Companion
only after configuring it. No GitHub request happens when the category is off,
the token is absent, outside connections are blocked, or emergency stop is
engaged. Requests are read-only to the GitHub API's authenticated repository
list, report accessible repositories and recent push dates, and are capped
at 2,000 entries with a partial-coverage warning. A push date does not establish
whether code built, passed tests, or deployed. Without an authorized token,
the briefing says not connected. Generic GitHub MCP connector support is not
implemented by this dedicated briefing integration.

Trading controls remain in the trading bot; a digest is only a summary and
never submits an order.
