# Outfit Checker

Paste photos of clothes from different stores, pick the piece you want from each,
and see them together as one outfit.

## Run it
Needs Node.js 22 (nodejs.org) and npm 11.10 or newer.

```
npm install -g npm@11.21.3
npm ci
npm run dev
```
`npm ci` installs exactly the checked versions in `package-lock.json`.

Open http://localhost:3000

## See which stores work
Create a file called `links.txt`, paste in real product links, one per line, then:
(Git ignores this file, so your links stay private.)

```
npm run check-links
```

## Where things are
- `src/lib/server/getProduct.ts`: turns a link into a product. Add a paid API or affiliate feed here.
- `src/lib/server/safeFetch.ts`: opens links without letting anyone reach private networks.
- `src/lib/server/cache.ts`: remembers products in memory. Swap for Supabase in version 2.
- `src/lib/photo.ts`: cuts one piece out of a photo.
- `public/garment-worker.mjs`: runs the clothing model in the browser. Photos are not uploaded.
- `public/models/`: the model, where it came from and its license.
- `src/lib/cutout.ts`: removes plain backgrounds, for shoes, bags and hats.
- `src/components/`: the canvas and item list.

`npm test` runs the tests.

## Package safety
`.npmrc` sets these rules for this folder:
- nothing published less than 7 days ago gets installed
- packages can't run their own code while installing
- versions are saved exactly, from the official npm registry only

After adding or updating a package, run `npm audit` and `npm audit signatures`.
If a security fix is too new for the 7-day rule, wait, or exempt that one
package with `min-release-age-exclude[]=name` in `.npmrc`.

## Before going live
- Set `IMAGE_SIGNING_SECRET` (see `.env.example`).
- Move the cache and `rateLimit.ts` to shared storage: each Vercel instance has its own memory.
- Check each store's terms on automated reading and reuse of photos.
