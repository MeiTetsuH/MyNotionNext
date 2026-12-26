import React, { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { TextEncoder, TextDecoder } from 'util'
import {
  parseMultiLang,
  parsePhotoSummary,
  formatPostSummary,
  formatNotionDate,
  getCombinedPhotos,
  getLocalizedBlogPosts,
  createTranslator,
  parseNotionWorkProject,
  extractNoteLines,
  resolvePhotoCover,
  resolvePostHref
} from '@/themes/field-notes/data'
import {
  LangProvider,
  useLang,
  resolveInitialLang
} from '@/themes/field-notes/components/LangContext'
import { Hero } from '@/themes/field-notes/components/Hero'
import { heroPhotos } from '@/themes/field-notes/components/constants'
import { generateStructuredData, pickPrimaryLanguage } from '@/components/SEO'
import { labSchedule, formatClock } from '@/themes/field-notes/components/LabFigure'

describe('Field Notes Theme Validations & Bug Fixes', () => {
  describe('parseMultiLang & parsePhotoSummary', () => {
    test('does not truncate emails or mentions containing @', () => {
      const email = 'contact@example.com'
      expect(parseMultiLang(email, 'zh')).toBe('contact@example.com')
      expect(parseMultiLang(email, 'en')).toBe('contact@example.com')

      const handle = '@username in text'
      expect(parseMultiLang(handle, 'zh')).toBe('@username in text')

      const triLang = '你好 @author || Hello @author || こんにちは @author'
      expect(parseMultiLang(triLang, 'zh')).toBe('你好 @author')
      expect(parseMultiLang(triLang, 'en')).toBe('Hello @author')
      expect(parseMultiLang(triLang, 'ja')).toBe('こんにちは @author')
    })

    test('correctly parses structured 3-part photo summary', () => {
      const photoMeta = '东京 · 新宿 || Tokyo · Shinjuku || 東京 · 新宿 @ 33mm f/2.8 @ 秋雨 || Autumn Rain || 秋の雨'
      const parsedZh = parsePhotoSummary(photoMeta, 'zh')
      expect(parsedZh.place).toBe('东京 · 新宿')
      expect(parsedZh.settings).toBe('33mm f/2.8')
      expect(parsedZh.description).toBe('秋雨')

      const parsedEn = parsePhotoSummary(photoMeta, 'en')
      expect(parsedEn.place).toBe('Tokyo · Shinjuku')
      expect(parsedEn.description).toBe('Autumn Rain')

      const parsedJa = parsePhotoSummary(photoMeta, 'ja')
      expect(parsedJa.place).toBe('東京 · 新宿')
      expect(parsedJa.description).toBe('秋の雨')
    })

    test('correctly parses 2-part photo summary (place @ settings) without leaking EXIF into description', () => {
      const twoPart =
        '富士宫 · 浅间大社 || Fujinomiya · Sengen Taisha || 富士宮・浅間大社 @ 33mm · f/4.5 · 1/1100s · ISO 320'
      const parsedZh = parsePhotoSummary(twoPart, 'zh')
      expect(parsedZh.place).toBe('富士宫 · 浅间大社')
      expect(parsedZh.settings).toBe('33mm · f/4.5 · 1/1100s · ISO 320')
      expect(parsedZh.description).toBe('')

      const parsedEn = parsePhotoSummary(twoPart, 'en')
      expect(parsedEn.place).toBe('Fujinomiya · Sengen Taisha')
      expect(parsedEn.settings).toBe('33mm · f/4.5 · 1/1100s · ISO 320')
      expect(parsedEn.description).toBe('')

      const parsedJa = parsePhotoSummary(twoPart, 'ja')
      expect(parsedJa.place).toBe('富士宮・浅間大社')
      expect(parsedJa.settings).toBe('33mm · f/4.5 · 1/1100s · ISO 320')
      expect(parsedJa.description).toBe('')

      expect(formatPostSummary(twoPart, 'ja')).toBe(
        '富士宮・浅間大社 · 33mm · f/4.5 · 1/1100s · ISO 320'
      )
    })

    test('recognises settings without a focal length and optional camera prefix', () => {
      const parsed = parsePhotoSummary('东京 || Tokyo || 東京 @ f/2 · 1/60 · ISO 800', 'en')
      expect(parsed.place).toBe('Tokyo')
      expect(parsed.camera).toBe('')
      expect(parsed.settings).toBe('f/2 · 1/60 · ISO 800')
      expect(parsed.description).toBe('')

      const withCamera = parsePhotoSummary(
        '东京 · 台场 || Odaiba, Tokyo || 東京・お台場 @ iPhone Air · 45mm · f/1.6 · 1/60s · ISO 320 @ 冬夜花火',
        'ja'
      )
      expect(withCamera.place).toBe('東京・お台場')
      expect(withCamera.camera).toBe('iPhone Air')
      expect(withCamera.settings).toBe('45mm · f/1.6 · 1/60s · ISO 320')
      expect(withCamera.description).toBe('冬夜花火')
    })

    test('does not mistake prose in the second segment for camera settings', () => {
      for (const prose of ['Miso soup at home', 'Hmm, rain again', 'Photos from the 1990s']) {
        const parsed = parsePhotoSummary(`家 @ ${prose}`, 'en')
        expect(parsed.settings).toBe('')
        expect(parsed.description).toBe(prose)
      }
    })
  })

  describe('formatNotionDate deterministic timezone formatting', () => {
    test('produces identical UTC date string regardless of server locale timezone', () => {
      // 2024-10-31 23:30:00 UTC (which would be Nov 1 in Tokyo)
      const post = { publishDate: 1730417400000 }
      const formatted = formatNotionDate(post)
      expect(formatted).toBe('2024.10.31')
    })
  })

  describe('getLocalizedBlogPosts without slug collapse and with stable sort', () => {
    test('preserves articles with empty or missing slug without collapsing them into one', () => {
      const posts = [
        { id: 'post-1', title: 'Post 1', slug: '', date: { start_date: '2024-10-01' } },
        { id: 'post-2', title: 'Post 2', slug: '', date: { start_date: '2024-10-01' } },
        { id: 'post-3', title: 'Post 3', slug: 'unique-slug', date: { start_date: '2024-10-02' } }
      ]

      const localized = getLocalizedBlogPosts(posts, 'zh')
      expect(localized.length).toBe(3)
      const ids = localized.map(p => p.id)
      expect(ids).toContain('post-1')
      expect(ids).toContain('post-2')
      expect(ids).toContain('post-3')
    })

    test('sorts stably when dates are identical', () => {
      const posts = [
        { id: 'b', title: 'B', slug: 'slug-b', date: { start_date: '2024-10-01' } },
        { id: 'a', title: 'A', slug: 'slug-a', date: { start_date: '2024-10-01' } }
      ]
      const sorted = getLocalizedBlogPosts(posts, 'zh')
      expect(sorted[0].id).toBe('b')
      expect(sorted[1].id).toBe('a')
    })

    test('keeps a non-photo summary containing " @ " intact', () => {
      const posts = [
        {
          id: 'talk',
          title: 'Talk',
          slug: 'talk',
          category: '随便聊聊',
          summary: 'Notes from a talk @ Tokyo || Notes from a talk @ Tokyo || 東京での講演メモ @ 渋谷',
          date: { start_date: '2024-10-01' }
        }
      ]
      expect(getLocalizedBlogPosts(posts, 'zh')[0].localizedSummary).toBe(
        'Notes from a talk @ Tokyo'
      )
      expect(getLocalizedBlogPosts(posts, 'ja')[0].localizedSummary).toBe(
        '東京での講演メモ @ 渋谷'
      )
    })
  })

  describe('SEO structured data & cover image safety', () => {
    test('escapes < in JSON-LD structured data', () => {
      const meta = {
        title: 'Article with </script><script>alert(1)</script>',
        description: 'Testing <tag> escaping',
        type: 'Post'
      }
      const data = generateStructuredData(meta, {}, 'https://example.com/p', '', 'Author', 'https://example.com')
      const json = JSON.stringify(data).replace(/</g, '\\u003c')
      expect(json).not.toContain('</script>')
      expect(json).toContain('\\u003c/script>')
    })
  })

  describe('SSR work project labels', () => {
    const page = {
      id: 'p1',
      title: '01 / R2FileBox',
      slug: 'https://github.com/example/r2filebox'
    }

    test('createTranslator resolves copy with zh fallback', () => {
      expect(createTranslator('en')('viewCode')).toBe('View on GitHub')
      expect(createTranslator('zh')('viewCode')).toBe('去 GitHub 看看')
      expect(createTranslator('xx')('viewCode')).toBe('去 GitHub 看看')
      expect(createTranslator('en')('no-such-key')).toBe('no-such-key')
    })

    test('parseNotionWorkProject with translator never leaks raw keys', () => {
      for (const lang of ['zh', 'en', 'ja']) {
        const parsed = parseNotionWorkProject(page, lang, createTranslator(lang))
        expect(parsed.linkLabel).not.toBe('viewCode')
        expect(parsed.linkLabel).toBe(createTranslator(lang)('viewCode'))
        expect(parsed.screens[0]).not.toBe('screenPreview')
      }
    })
  })

  describe('pickPrimaryLanguage for crawler-facing meta', () => {
    test('keeps the first language of inline multilingual text', () => {
      expect(
        pickPrimaryLanguage('Nas折腾合集 || Building Around a Home NAS || NAS を中心に')
      ).toBe('Nas折腾合集')
    })

    test('reduces each segment of a structured photo summary', () => {
      expect(
        pickPrimaryLanguage(
          '东京 · 新宿 || Tokyo · Shinjuku || 東京 · 新宿 @ 33mm f/2.8 @ 秋雨 || Autumn Rain || 秋の雨'
        )
      ).toBe('东京 · 新宿 · 33mm f/2.8 · 秋雨')
      expect(
        pickPrimaryLanguage('静冈·浅间大社 @ 33mm · f/2.5 · 1/10500s · ISO 640')
      ).toBe('静冈·浅间大社 · 33mm · f/2.5 · 1/10500s · ISO 640')
    })

    test('keeps non-photo multilingual text containing " @ " intact in primary language', () => {
      expect(
        pickPrimaryLanguage(
          'Notes from a talk @ Tokyo || Notes from a talk @ Tokyo || 東京での講演メモ @ 渋谷'
        )
      ).toBe('Notes from a talk @ Tokyo')
    })

    test('does not treat prose with several " @ " as a photo summary', () => {
      expect(pickPrimaryLanguage('Meetup @ Tokyo @ 2024')).toBe(
        'Meetup @ Tokyo @ 2024'
      )
      expect(
        pickPrimaryLanguage(
          'Meetup @ Tokyo @ 2024 || Meetup @ Tokyo @ 2024 || 東京 @ 渋谷 @ 2024'
        )
      ).toBe('Meetup @ Tokyo @ 2024')
    })

    test('keeps a photo description that itself contains " @ "', () => {
      expect(
        pickPrimaryLanguage(
          '东京 || Tokyo || 東京 @ 33mm · f/2 @ 秋雨 @ 新宿 || Rain @ Shinjuku || 雨 @ 新宿'
        )
      ).toBe('东京 · 33mm · f/2 · 秋雨 @ 新宿')
    })

    test('leaves plain text, emails and empty values untouched', () => {
      expect(pickPrimaryLanguage('Plain title')).toBe('Plain title')
      expect(pickPrimaryLanguage('mail me @ a@b.com')).toBe('mail me @ a@b.com')
      expect(pickPrimaryLanguage(undefined)).toBeUndefined()
      expect(pickPrimaryLanguage('')).toBe('')
    })
  })

  describe('labSchedule on the Tokyo day', () => {
    const at = (h, m, sec = 0) => h * 3600 + m * 60 + sec

    test('counts down to the next job to the second', () => {
      const s = labSchedule(at(18, 36, 1))
      expect(s.busy).toBeNull()
      expect(s.next.id).toBe('trend')
      expect(s.next.at).toBe('20:00')
      expect(formatClock(s.left)).toBe('01:23:59')
    })

    test('reports the job in progress and what it lights up', () => {
      const s = labSchedule(at(16, 40, 5))
      expect(s.busy.id).toBe('health')
      expect(formatClock(s.elapsed)).toBe('00:10:05')
      expect(s.links.has('tailscale')).toBe(true)
      expect(s.nodes.has('muse')).toBe(true)
    })

    test('heartbeat every 10 minutes and photo sync on the hour', () => {
      const s = labSchedule(at(13, 0, 30))
      expect(s.links.has('tunnel')).toBe(true)
      expect(s.links.has('photo')).toBe(true)
      const later = labSchedule(at(13, 7, 0))
      expect(later.links.has('tunnel')).toBe(false)
      expect(later.beatLeft).toBe(180)
      expect(later.photoLeft).toBe(53 * 60)
    })

    test('wraps to tomorrow morning after the last job', () => {
      const s = labSchedule(at(23, 0))
      expect(s.next.id).toBe('snapshot')
      expect(formatClock(s.left)).toBe('04:00:00')
    })
  })

  describe('extractNoteLines for the back of a photo', () => {
    const blockMap = {
      block: {
        p1: { value: { id: 'p1', type: 'page', content: ['t1', 'img', 't2', 'h4'] } },
        t1: { value: { id: 't1', type: 'text', properties: { title: [['Blue sky, red shrine.']] } } },
        img: { value: { id: 'img', type: 'image', properties: { title: [['ignored']] } } },
        t2: { value: { id: 't2', type: 'bulleted_list', properties: { title: [['Place: Shizuoka']] }, content: ['t3'] } },
        t3: { value: { id: 't3', type: 'text', properties: { title: [['nested line']] } } },
        h4: { value: { id: 'h4', type: 'header_4', properties: { title: [['Subheading 4']] } } }
      }
    }
    test('keeps text blocks in order, flattens children and skips media', () => {
      expect(extractNoteLines(blockMap, 'p1', 'en')).toEqual([
        { type: 'text', text: 'Blue sky, red shrine.' },
        { type: 'bulleted_list', text: 'Place: Shizuoka' },
        { type: 'text', text: 'nested line' },
        { type: 'header_4', text: 'Subheading 4' }
      ])
    })
  })

  describe('Polaroid viewer aspect ratio metadata', () => {
    test('provides synchronous aspect ratio for portrait and landscape photos', () => {
      const combined = getCombinedPhotos([], 'ja')
      expect(combined).toHaveLength(18)
      const portraitFiles = new Set(['tree', 'bamboo', 'north', 'sengen', 'fuji-sea'])
      const fourThreeFiles = new Set(['odaiba-fireworks'])
      for (const item of combined) {
        expect(typeof item.ratio).toBe('number')
        const fileMatch = item.fullSrc.match(/\/assets\/([a-z0-9-]+)\.jpg$/)
        const fileName = fileMatch ? fileMatch[1] : ''
        if (portraitFiles.has(fileName)) {
          expect(item.ratio).toBeLessThan(0.95)
          expect(item.ratio).toBeCloseTo(2 / 3, 2)
        } else if (fourThreeFiles.has(fileName)) {
          expect(item.ratio).toBeCloseTo(4 / 3, 3)
        } else {
          expect(item.ratio).toBeCloseTo(1.5, 2)
        }
      }
      expect(heroPhotos[0].ratio).toBeCloseTo(4 / 3, 3)
      expect(heroPhotos[1].ratio).toBeCloseTo(3 / 4, 3)
    })

    test('merges unmatched local photos with Notion photo pages and localizes Odaiba fireworks in 3 languages', () => {
      const notionSubset = [
        {
          id: 'n-harumi-cloud',
          category: '拍的照片',
          slug: 'article/photo-harumi-cloud',
          date: { start_date: '2026-10-24' },
          title: '花火，把云照亮 || Fireworks lighting up the clouds || 花火が、雲を照らす',
          summary:
            '东京 · 晴海 || Harumi, Tokyo || 東京・晴海 @ 33mm · f/8 · 2s · ISO 160 @ 云遮住了一半花火，也接住了它的光。 || The cloud hid half the firework, and caught its light. || 雲は花火の半分を隠し、その光を受け止めていた。'
        }
      ]

      const zhList = getCombinedPhotos(notionSubset, 'zh')
      expect(zhList).toHaveLength(18)
      expect(
        zhList.filter(p => p.fullSrc.endsWith('/harumi-cloud.jpg'))
      ).toHaveLength(1)
      const odaibaZh = zhList[zhList.length - 1]
      expect(odaibaZh).toMatchObject({
        isNotion: false,
        fullSrc: '/themes/field-notes/assets/odaiba-fireworks.jpg',
        thumbSrc: '/themes/field-notes/assets/odaiba-fireworks-small.jpg',
        date: '2026.12.19',
        camera: 'iPhone Air',
        settings: '45mm · f/1.6 · 1/60s · ISO 320',
        place: '东京 · 台场',
        title: '冬夜，桥边的花火',
        description: '晴朗的冬夜，花火和一排船灯一起把海面照亮。'
      })

      const enOdaiba = getCombinedPhotos(notionSubset, 'en')[17]
      expect(enOdaiba.place).toBe('Odaiba, Tokyo')
      expect(enOdaiba.title).toBe('Winter fireworks by the bridge')
      expect(enOdaiba.description).toBe(
        'On a clear winter night, fireworks and a row of lantern boats lit up the bay.'
      )

      const jaOdaiba = getCombinedPhotos(notionSubset, 'ja')[17]
      expect(jaOdaiba.place).toBe('東京・お台場')
      expect(jaOdaiba.title).toBe('冬の夜、橋のそばの花火')
      expect(jaOdaiba.description).toBe(
        'よく晴れた冬の夜、花火と屋形船の灯りが海面を照らしていた。'
      )

      expect(
        resolvePhotoCover({
          category: '拍的照片',
          slug: 'article/photo-odaiba-fireworks',
          pageCover: ''
        })
      ).toBe('/themes/field-notes/assets/odaiba-fireworks.jpg')

      const withTemplateStockCover = getCombinedPhotos(
        [
          {
            id: 'n-odaiba',
            category: '拍的照片',
            slug: 'article/photo-odaiba-fireworks',
            date: { start_date: '2026-12-19' },
            title:
              '冬夜，桥边的花火 || Winter fireworks by the bridge || 冬の夜、橋のそばの花火',
            summary:
              '东京 · 台场 || Odaiba, Tokyo || 東京・お台場 @ iPhone Air · 45mm · f/1.6 · 1/60s · ISO 320 @ 晴朗的冬夜，花火和一排船灯一起把海面照亮。',
            pageCover: 'https://www.notion.so/images/page-cover/solid_beige.png',
            pageCoverThumbnail: 'https://www.notion.so/images/page-cover/solid_beige.png'
          }
        ],
        'zh'
      )
      const matchedOdaiba = withTemplateStockCover.find(p => p.key === 'notion-n-odaiba')
      expect(matchedOdaiba).toMatchObject({
        isNotion: true,
        thumbSrc: '/themes/field-notes/assets/odaiba-fireworks-small.jpg',
        fullSrc: '/themes/field-notes/assets/odaiba-fireworks.jpg',
        camera: 'iPhone Air',
        ratio: 4 / 3
      })
      expect(
        resolvePhotoCover({
          category: '拍的照片',
          slug: 'article/photo-odaiba-fireworks',
          pageCover: 'https://www.notion.so/images/page-cover/solid_beige.png'
        })
      ).toBe('/themes/field-notes/assets/odaiba-fireworks.jpg')
    })
  })

  describe('resolveInitialLang & resolvePostHref', () => {
    test('prioritises explicit ?lang= / ?locale= query over saved storage', () => {
      expect(
        resolveInitialLang({
          search: '?lang=en',
          saved: 'ja',
          languages: ['zh-CN']
        })
      ).toEqual({ lang: 'en', fromQuery: true })

      expect(
        resolveInitialLang({
          search: '?locale=ja-JP',
          saved: 'zh',
          languages: ['en-US']
        })
      ).toEqual({ lang: 'ja', fromQuery: true })
    })

    test('uses valid saved storage and ignores invalid saved values', () => {
      expect(
        resolveInitialLang({
          search: '',
          saved: 'ja',
          languages: ['en-US']
        })
      ).toEqual({ lang: 'ja', fromQuery: false })

      expect(
        resolveInitialLang({
          search: '',
          saved: 'corrupted-value',
          languages: ['fr-FR', 'de-DE']
        })
      ).toEqual({ lang: 'en', fromQuery: false })
    })

    test('maps CJK browser locales directly and falls back non-CJK international locales to en', () => {
      expect(
        resolveInitialLang({ search: '', saved: '', languages: ['zh-TW', 'en'] })
      ).toEqual({ lang: 'zh', fromQuery: false })
      expect(
        resolveInitialLang({ search: '', saved: '', languages: ['ja-JP'] })
      ).toEqual({ lang: 'ja', fromQuery: false })
      expect(
        resolveInitialLang({ search: '', saved: '', languages: ['ko-KR'] })
      ).toEqual({ lang: 'en', fromQuery: false })
      expect(
        resolveInitialLang({ search: '', saved: '', languages: [] })
      ).toEqual({ lang: 'zh', fromQuery: false })
    })

    test('normalizes internal post hrefs without protocol-relative //slug bugs', () => {
      expect(resolvePostHref({ slug: '/article/dev5' })).toBe('/article/dev5')
      expect(resolvePostHref({ href: '//article/dev5' })).toBe('/article/dev5')
      expect(resolvePostHref({ slug: 'article/live2' })).toBe('/article/live2')
      expect(
        resolvePostHref({ slug: 'https://github.com/MeiTetsuH/R2FileBox' })
      ).toBe('https://github.com/MeiTetsuH/R2FileBox')
      expect(resolvePostHref({}, '', '#work')).toBe('#work')
    })

    test('hydrates Hero + LangProvider cleanly in React 18 without mismatch or fetchpriority warnings', () => {
      const Probe = () => {
        const { lang, t } = useLang()
        return (
          <div data-testid='probe' data-lang={lang}>
            {t('filterAll')}
          </div>
        )
      }
      const tree = (
        <LangProvider>
          <Probe />
          <Hero />
        </LangProvider>
      )

      if (!global.TextEncoder) global.TextEncoder = TextEncoder
      if (!global.TextDecoder) global.TextDecoder = TextDecoder
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const { renderToString } = require('react-dom/server')
      const ssrSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
      const ssrHtml = renderToString(tree)
      ssrSpy.mockRestore()
      const container = document.createElement('div')
      container.innerHTML = ssrHtml
      document.body.appendChild(container)

      const originalHref = window.location.href
      window.history.replaceState({}, '', '/?lang=en')
      window.localStorage.setItem('h-mz-language', 'ja')

      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
      let root = null
      try {
        act(() => {
          root = hydrateRoot(container, tree)
        })

        expect(errorSpy).not.toHaveBeenCalled()
        expect(container.querySelector('img[fetchpriority="high"]')).not.toBeNull()
        const probe = container.querySelector('[data-testid="probe"]')
        expect(probe?.getAttribute('data-lang')).toBe('en')
        expect(probe?.textContent).toBe('All')
        expect(window.localStorage.getItem('h-mz-language')).toBe('en')
        expect(document.documentElement.lang).toBe('en')
      } finally {
        act(() => {
          if (root) root.unmount()
        })
        container.remove()
        errorSpy.mockRestore()
        window.history.replaceState({}, '', originalHref)
        window.localStorage.clear()
      }
    })
  })
})
