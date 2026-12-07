import { timelineEvents, getArtifactEvents } from '../timeline'
import { getChapterById } from '../chapters'
import { decodeHexToAscii, isValidHex64 } from '../../utils/onChainArtifact'

describe('timeline and on-chain artifacts integrity', () => {
  it('maintains chronological order by year', () => {
    for (let i = 1; i < timelineEvents.length; i += 1) {
      expect(timelineEvents[i].year).toBeGreaterThanOrEqual(timelineEvents[i - 1].year)
    }
  })

  it('maps every timeline event chapterId to a real chapter', () => {
    for (const event of timelineEvents) {
      if (event.chapterId != null) {
        expect(getChapterById(event.chapterId), `invalid chapterId on ${event.title.en}`).toBeTruthy()
      }
    }
  })

  it('has 10 verified Bitcoin on-chain artifacts with valid hashes, explorer links, and bilingual facts', () => {
    const artifacts = getArtifactEvents()
    expect(artifacts.length).toBeGreaterThanOrEqual(10)

    for (const event of artifacts) {
      const { artifact } = event
      expect(typeof artifact.blockHeight).toBe('number')
      expect(artifact.blockHeight).toBeGreaterThanOrEqual(0)
      expect(isValidHex64(artifact.blockHash), `blockHash for ${event.title.en}`).toBe(true)

      if (artifact.txid) {
        expect(isValidHex64(artifact.txid), `txid for ${event.title.en}`).toBe(true)
      }

      expect(artifact.explorerUrl).toMatch(/^https:\/\/mempool\.space\/(block|tx)\/[0-9a-f]{64}$/)
      expect(artifact.fact.zh).toBeTruthy()
      expect(artifact.fact.en).toBeTruthy()

      if (artifact.rawHex) {
        const decoded = decodeHexToAscii(artifact.rawHex)
        expect(decoded).toContain(artifact.decodedMessage)
      }
    }
  })

  it('decodes the Genesis Block coinbase hex verbatim', () => {
    const genesis = timelineEvents.find((e) => e.artifact?.blockHeight === 0)
    expect(genesis).toBeTruthy()
    expect(decodeHexToAscii(genesis.artifact.rawHex)).toContain(
      'The Times 03/Jan/2009 Chancellor on brink of second bailout for banks',
    )
  })
})
