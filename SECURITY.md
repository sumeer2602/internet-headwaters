# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub:
**Security** tab, then **Report a vulnerability**
(https://github.com/sumeer2602/internet-headwaters/security/advisories/new), or email
muhahmad@cs.stonybrook.edu.

Include what you found, how to reproduce it and what an attacker could do. You will get a reply
within a week. Please give us a reasonable time to fix it before you disclose it.

## Scope

In scope: this repository's code and the reference instance at https://internet-headwaters.sumeer.net,
for example injection, path traversal, ways around the rate limits, cross site scripting through data
values, or leaks of files or secrets.

Out of scope: errors in the upstream datasets (please open a "Data problem" issue instead), denial of
service by sheer volume, and findings from automated scanners without a working example.

Please do not run load tests or scanners against the reference instance. Run your own copy instead
([docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)).
