/**
 * AvatarSheet.tsx - AVATAR: the object worn as an avatar in ONOSENDAI. Its
 * FIRST-PERSON EYE (DECK-0003 §1.17, where a wearer looks from in WALK) and
 * its FACING (§1.18, how it turns as it moves). ONOSENDAI's AVATAR sheet
 * (workshop/sheets/AvatarSheet.tsx), ported 2026-12-15, with what this app
 * writes of an avatar: no avatar of your own to wear or publish here.
 */

import { useWorkshop } from '../../store/useWorkshop'
import { FacingRow } from '../FacingRow'
import { Field, Switch } from '../Switch'

export function AvatarBody(): JSX.Element | null {
  const shard = useWorkshop((s) => s.current())
  const showEye = useWorkshop((s) => s.showEye)
  const w = useWorkshop.getState
  if (!shard) return null
  return (
    <>
      {/* Off by default, so walls and chairs carry no marker; for an object built as an avatar. */}
      <div className="workshop__row">
        <Field id="ws-eye" label="First-person eye" hint="Where a wearer looks from in WALK.">
          <Switch id="ws-eye" className="ui-switch--ok" checked={showEye} onCheckedChange={(v) => w().setShowEye(v)} />
        </Field>
      </div>
      <FacingRow shard={shard} />
    </>
  )
}
