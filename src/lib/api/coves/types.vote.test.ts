import { describe, expectTypeOf, it } from 'vitest'
import type { AtUri, CID, CreateVoteOutput } from './types'

// The backend sends the created vote's `uri` and `cid` together, or omits both
// when the create toggled an existing vote off. The type says so, so a caller
// that has checked `uri` holds a `cid` without a cast.
describe('CreateVoteOutput', () => {
  it('narrows cid to CID once uri is present', () => {
    const narrowCid = (result: CreateVoteOutput) => {
      if (result.uri) {
        expectTypeOf(result.cid).toEqualTypeOf<CID>()
      }
    }
    expectTypeOf(narrowCid).toBeFunction()
  })

  it('rejects a uri without its cid', () => {
    expectTypeOf<{ uri: AtUri }>().not.toExtend<CreateVoteOutput>()
    expectTypeOf<{ uri: AtUri; cid: CID }>().toExtend<CreateVoteOutput>()
    expectTypeOf<object>().toExtend<CreateVoteOutput>()
  })
})
