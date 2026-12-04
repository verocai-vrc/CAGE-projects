// CampScreen.tsx — Loop 3.2 built the camp-week energy allocation screen
// (DESIGN.md §8.1); Loop 6.7 rebuilds it on the component kit. Player splits
// the week's energy budget across training / weight management / rest / life
// via `BudgetSplit` — a single bar, not four independent sliders — then
// resolves the week, updating the career store's player fighter, week,
// energy, life bars, hype, and cut discipline.
//
// The over-budget warning and its state are gone: `BudgetSplit` cannot
// produce a total above the budget by construction (a divider can only move
// within the space its neighbours hold), so there is nothing to warn about.
// `clampAllocation` stays in career/camp.ts as an engine-side guard against
// any other caller, per DESIGN.md §15.8.

import { useEffect, useState } from 'preact/hooks';
import { resolveCampWeek, type CampAllocation } from '../../career/camp';
import { campFocusMultiplier, resolveLifeWeek, trainingPartnerQuality } from '../../career/life';
import { payGymDues, resolveGym, trainingPartnerCeiling } from '../../career/gym';
import { resolveWeightCutWeek } from '../../career/weightcut';
import { balance } from '../../content';
import { t } from '../../i18n';
import { useCageStore } from '../../state/store';
import { navigate } from '../../router';
import { HUB_ROUTE, LIFE_ROUTE } from '../../routes';
import { BudgetSplit, type BudgetPillar } from '../components/BudgetSplit';
import { Button } from '../components/Button';
import { Meter } from '../components/Meter';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { preloadLifeDeck } from './LifeScreen';

const pillars = (): BudgetPillar[] => [
  { id: 'training', label: t('camp.pillar.training') },
  { id: 'weightManagement', label: t('camp.pillar.weightManagement') },
  { id: 'rest', label: t('camp.pillar.rest') },
  { id: 'life', label: t('camp.pillar.life') },
];

const EMPTY_ALLOCATION: Required<CampAllocation> = {
  training: 0,
  weightManagement: 0,
  rest: 0,
  life: 0,
};

// §16.3 row 7: camp's exit is the hub. M6 Loop 6.12 handed this forward as a
// finding — "`#/camp` has no back path, so the keyboard run reaches the hub by
// hash rather than by control" — and this is the loop that owns it.
const campBack = () => ({ href: HUB_ROUTE, label: t('app.back.career') });

export function CampScreen() {
  const career = useCageStore((s) => s.career);
  const updateCareer = useCageStore((s) => s.updateCareer);

  const [allocation, setAllocation] = useState<Required<CampAllocation>>(EMPTY_ALLOCATION);

  // Camp hands off to `#/life` on resolve, and the life deck is a fetched chunk
  // (§15.9's cut). Start the fetch while the player is still splitting energy,
  // so the hand-off lands on the week's event rather than on "Loading…". A
  // failure here is LifeScreen's to report, not camp's.
  useEffect(() => {
    preloadLifeDeck().catch(() => {});
  }, []);

  const budget = balance.weeklyEnergyBudget;
  const spent = allocation.training + allocation.weightManagement + allocation.rest + allocation.life;

  function resolveWeek() {
    if (!career.player) return;
    // Loop 7.8 (§16.8): all three gym effects land here, which is the section's
    // own test of whether a gym ships — "a gym that does not touch camp does
    // not ship."
    // Loop 7.9: resolveGym, not gymById — after a move the player trains at a
    // procedural gym that exists in no content file and so cannot be looked up
    // by id. Anchor gyms still resolve exactly as before.
    const gym = resolveGym(career);
    const result = resolveCampWeek(career.player, allocation, balance, {
      // The gym's reputation is the CEILING; the life bar modulates it. Before
      // this, a full bar at a terrible gym trained as well as one at the best
      // room in the country.
      trainingPartnerQuality: trainingPartnerCeiling(gym) * trainingPartnerQuality(career.lifeBars),
      focusMultiplier: campFocusMultiplier(career.lifeBars),
      specialty: gym.specialty,
    });
    const { bars, hype } = resolveLifeWeek(career.lifeBars, career.hype, result.energySpent.life, balance);
    const weightCutProgress = resolveWeightCutWeek(
      career.weightCutProgress,
      result.energySpent.weightManagement,
      balance,
    );
    updateCareer({
      player: result.fighter,
      week: career.week + 1,
      energy: result.energyRemaining,
      lifeBars: bars,
      hype,
      weightCutProgress,
      // §16.8 effect 3: the weekly drain that gives "sponsors: gym dues unpaid"
      // something to actually be about.
      purse: payGymDues(career.purse, gym),
    });
    setAllocation(EMPTY_ALLOCATION);
    // §16.3 row 8: life's entry is "hub; auto after each camp week". This is the
    // "auto" half, and it is what makes the deck reachable in ordinary play
    // rather than only to a player who thinks to go looking for it. The week has
    // already been written above, so `LifeScreen` draws against the week that
    // just resolved.
    navigate(LIFE_ROUTE);
  }

  // Loop 8.1: `resolveRoute` sends a player with no career to the title before
  // this screen mounts, so the branch below is unreachable through the router.
  // It stays as a type narrowing and as the honest answer if the screen is ever
  // rendered directly — §16.3 gives every screen an empty state, not a crash.
  if (!career.player) {
    return (
      <Screen register="file" id="camp-screen" title={t('camp.title')} plate="gym" back={campBack()}>
        <Sheet>
          <p>{t('camp.empty')}</p>
        </Sheet>
      </Screen>
    );
  }

  return (
    <Screen
      register="file"
      id="camp-screen"
      eyebrow={t('camp.eyebrow', { week: career.week + 1, name: career.player.name })}
      title={t('camp.title')}
      plate="gym"
      back={campBack()}
    >
      <Sheet title={t('camp.standing.title')} caption={t('camp.standing.caption', { week: career.week + 1 })}>
        {/* Loop 8.7: the first place in the game `condition.health` is visible.
            Camp is where it belongs, because camp is where the only lever on it
            is — `rest` competes with training for the same weekly budget, and
            until this row a player spending energy on rest was feeding a number
            no screen displayed. It is also the number that ends a career on
            wear (§8.5), which is not a reading to spring on somebody. */}
        <Meter label={t('hub.condition')} value={career.player.condition.health} />
        <Meter label={t('life.bar.trainingPartners')} value={career.lifeBars.trainingPartners} />
        <Meter label={t('life.bar.partner')} value={career.lifeBars.partner} />
        <Meter label={t('life.bar.sponsors')} value={career.lifeBars.sponsors} />
        <Meter label={t('hub.hype')} value={career.hype} />
        <Meter label={t('hub.cutDiscipline')} value={career.weightCutProgress} />
      </Sheet>

      <Sheet title={t('camp.energy.title')} caption={t('camp.energy.caption', { n: budget })}>
        <BudgetSplit
          budget={budget}
          pillars={pillars()}
          value={allocation}
          onChange={(next) =>
            setAllocation({
              training: next.training ?? 0,
              weightManagement: next.weightManagement ?? 0,
              rest: next.rest ?? 0,
              life: next.life ?? 0,
            })
          }
        />
        <Button variant="primary" block onClick={resolveWeek} disabled={spent === 0}>
          {t('camp.resolve')}
        </Button>
      </Sheet>
    </Screen>
  );
}
