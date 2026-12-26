import { ApiError } from '../../lib/api/client'
import { companion, type MilkBag } from '../../lib/api/companion'

/** The bag a scanned or typed code names: asked of the server, and with no connection found among the bags this phone has read. */
export async function findBag(code: string, known: MilkBag[]): Promise<MilkBag> {
  try {
    const bag = await companion.milk.byCode(code)
    // A waiting bottle has already taken from it here.
    return known.find((b) => b.id === bag.id && b.uses.some((u) => u.id < 0)) ?? bag
  } catch (err) {
    const here = err instanceof ApiError && err.status < 500 ? undefined : known.find((b) => b.code === code.trim().toUpperCase())
    if (here) return here
    throw err
  }
}
