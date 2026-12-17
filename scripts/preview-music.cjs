// Optional snapshot of public metadata for Hugo's development server.
// Keep media remote and use the same pagination/sort rules as the deployed function.
const { handler } = require('../netlify/functions/music-library')
const { writeFile } = require('node:fs/promises')

async function snapshot() {
  const pages = {}
  const folders = new Set([''])
  for (const folder of folders) {
    for (const sort of ['numeric', 'title']) {
      for (let page = 1; ; page++) {
        const result = await handler({ queryStringParameters: { folder, sort, page } })
        if (result.statusCode !== 200) throw new Error(result.body)
        const data = JSON.parse(result.body)
        pages[JSON.stringify([folder, sort, page])] = data
        for (const child of data.folders) folders.add(folder + child + '/')
        if (!data.pageInfo.hasMore) break
      }
    }
  }
  await writeFile('assets/music-preview.json', JSON.stringify(pages))
  console.log('Cached %d pages from %d folders for hugo server.', Object.keys(pages).length, folders.size)
}
snapshot().catch(error => { console.error(error); process.exitCode = 1 })
