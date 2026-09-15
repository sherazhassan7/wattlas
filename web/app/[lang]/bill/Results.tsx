'use client';

import { useEffect } from 'react';

import { contextSummaryMessage, requestHandoff, writeContext } from '@/lib/chat/context';
import type { HandoffDetail } from '@/lib/chat/context';

import { contextFromRequest } from './toContext';
import tariffJson from '@/data/2026-CY.json';
import type { AdviceResult } from './actions';
import type { Provenance } from '@/lib/bill/types';
import type { GrandfatheringLoss, SizeAssessment, StorageOption } from '@/lib/solar/types';

const rs = (n: number) =>
  `Rs ${Math.round(n).toLocaleString('en-US')}`;

const Prov = ({ p }: { p: Provenance }) => (
  <span className={`wb-prov wb-prov--${p}`} title={PROV_MEANING[p]}>
    {p}
  </span>
);

const PROV_MEANING: Record<Provenance, string> = {
  measured: 'Read off your own bill',
  derived: 'Calculated from the notified tariff',
  estimated: 'Calculated from typical figures, not your own',
  synthetic: 'Calculated from a constructed profile, not measured data',
};

/* ---------------------------------------------------------------------------
   The slab ladder.

   Drawn stepped rather than continuous because the tariff IS stepped. Under the
   repricing interpretation, settled from a real bill, every unit in the month
   is charged at the rate of the band the monthly total lands in. So moving from
   199 to 201 units does not add two units of cost, it reprices the entire
   month. A bar chart or gauge would draw that as a smooth ramp and the reader
   would take away exactly the wrong idea.
   ------------------------------------------------------------------------- */

interface Band {
  min: number;
  max: number | null;
  rate: number;
}

function bandsFor(status: 'lifeline' | 'protected' | 'unprotected'): Band[] {
  const slabs = (tariffJson as any).domestic[status].slabs;
  return slabs.map((s: any) => ({ min: s.minUnits, max: s.maxUnits, rate: s.ratePerUnit }));
}

function SlabLadder({
  units,
  statusApplied,
  nextBoundary,
  unitsToBoundary,
  costOfCrossing,
  isCliff,
}: {
  units: number;
  statusApplied: 'lifeline' | 'protected' | 'unprotected';
  nextBoundary: number | null;
  unitsToBoundary: number | null;
  costOfCrossing: number | null;
  isCliff: boolean;
}) {
  const bands = bandsFor(statusApplied);
  const hereIndex = bands.findIndex((b) => b.max === null || units <= b.max);

  return (
    <div className="wb-ladder">
      {bands.map((b, i) => {
        const here = i === hereIndex;
        const cliffAfterThis = isCliff && nextBoundary !== null && b.max === nextBoundary;
        const cls = here ? 'wb-rung wb-rung--here' : i < hereIndex ? 'wb-rung wb-rung--below' : 'wb-rung';
        return (
          <div key={i}>
            <div className={cls}>
              <span className="wb-rung__range">
                {b.max === null ? `${b.min} units and above` : `${b.min} to ${b.max} units`}
                {here ? ' \u00b7 you are here' : ''}
              </span>
              <span className="wb-rung__rate">Rs {b.rate.toFixed(2)}</span>
            </div>

            {cliffAfterThis && (
              <div className="wb-cliff">
                <p className="wb-cliff__head">
                  <span>The {nextBoundary}-unit cliff</span>
                  <span className="ur">دو سو یونٹ کی حد</span>
                </p>
                <p className="wb-cliff__body">
                  You have <strong>{unitsToBoundary} units</strong> of room left this month. Going one
                  unit past {nextBoundary} does not cost one unit. It moves your whole month onto the
                  higher table, which costs about{' '}
                  <span className="wb-cliff__cost">{costOfCrossing !== null ? rs(costOfCrossing) : '-'}</span>{' '}
                  more.
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   What a pre-February-2026 agreement is worth, in rupees.

   Quantified rather than warned about. "You would lose your grandfathered
   rate" does not tell anyone whether to care; a number does.
   ------------------------------------------------------------------------- */

function Grandfathering({ g }: { g: GrandfatheringLoss }) {
  return (
    <div className="wb-forfeit">
      <p className="wb-forfeit__head">
        <span>What you would give up</span>
        <span className="ur">آپ کیا کھو دیں گے</span>
      </p>
      <p className="wb-figure wb-figure--cliff" style={{ margin: '0.25rem 0 0' }}>
        {rs(g.annualLossPkr)}
        <span className="wb-forfeit__unit">a year</span>
        <Prov p={g.provenance} />
      </p>
      <dl className="wb-spec">
        <dt>Your rate now</dt>
        <dd>Rs {g.oldRatePkrPerUnit} a unit sold back</dd>
        <dt>Rate if you change anything</dt>
        <dd>Rs {g.newRatePkrPerUnit} a unit</dd>
        <dt>You sell back</dt>
        <dd>about {Math.round(g.monthlyExportKwh)} units a month</dd>
        {g.annualGainFromExpansionPkr !== null && (
          <>
            <dt>More panels would earn</dt>
            <dd>{rs(g.annualGainFromExpansionPkr)} a year</dd>
          </>
        )}
      </dl>
    </div>
  );
}

/* One path, as a card, so the two can be read against each other. */
function PathCard({
  title,
  titleUr,
  note,
  size,
  chosen,
}: {
  title: string;
  titleUr: string;
  note: string;
  size: SizeAssessment | null;
  chosen: boolean;
}) {
  return (
    <div className={`wb-path${chosen ? ' wb-path--chosen' : ''}`}>
      <p className="wb-path__head">
        <span>{title}</span>
        <span className="ur">{titleUr}</span>
      </p>
      {size ? (
        <>
          <p className="wb-path__size">{size.kwp} kW</p>
          <p className="wb-path__meta">
            {rs(size.upfrontCostPkr[0])} to {rs(size.upfrontCostPkr[1])}
            {size.paybackYears[1] !== null && (
              <>
                {' · '}
                pays back in {size.paybackYears[0]} to {size.paybackYears[1]} years
              </>
            )}
          </p>
        </>
      ) : (
        <p className="wb-path__meta">Not available to you.</p>
      )}
      <p className="wb-path__note">{note}</p>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Batteries.

   The misconception first, because most buyers arrive believing a battery cuts
   the bill by shifting usage to cheaper hours, and without a time-of-use meter
   that saves exactly nothing. Correcting that is more useful than any figure
   below it.
   ------------------------------------------------------------------------- */

function Battery({
  option,
  batteryFree,
  reliabilityOnly,
}: {
  option: StorageOption;
  batteryFree: StorageOption | null;
  reliabilityOnly: boolean;
}) {
  const b = option.battery!;
  return (
    <section className="wb-section">
      <h2>A battery, if you want one</h2>

      {b.misconceptions.map((m, i) => (
        <p className="wb-correction" key={i}>
          {m}
        </p>
      ))}

      {reliabilityOnly ? (
        <p className="wb-verdict__body">
          <strong>This does not pay back on savings.</strong> At your usage a {b.capacityKwh} kWh
          battery earns about {rs(b.annualValuePkr)} a year, which will not cover
          {' '}{rs(b.upfrontCostPkr[0])} to {rs(b.upfrontCostPkr[1])} inside its life. If you buy
          one, you are buying power during load shedding, not savings. That may still be worth it to
          you. This page does not try to price it.
        </p>
      ) : (
        <p className="wb-verdict__body">
          A {b.capacityKwh} kWh battery is worth adding.
          {batteryFree && option.kwp > batteryFree.kwp && (
            <>
              {' '}
              It also makes a bigger array worth buying, {batteryFree.kwp} kW without it against{' '}
              {option.kwp} kW with it, because power that would have been wasted now has somewhere
              to go.
            </>
          )}
        </p>
      )}

      <dl className="wb-spec">
        <dt>Costs</dt>
        <dd>
          {rs(b.upfrontCostPkr[0])} to {rs(b.upfrontCostPkr[1])}
          <Prov p="estimated" />
        </dd>
        <dt>Saves</dt>
        <dd>{rs(b.annualValuePkr)} a year</dd>
        <dt>Worth per unit stored</dt>
        <dd>Rs {b.valuePerKwhCycledPkr.toFixed(1)}</dd>
        <dt>Expected life</dt>
        <dd>
          {Math.round(b.lifeYears[0])} to {Math.round(b.lifeYears[1])} years
          {b.lifeLimitedBy === 'cycles' && ', limited by how hard you cycle it'}
        </dd>
        {b.paybackYears[1] !== null && (
          <>
            <dt>Pays back in</dt>
            <dd>
              {b.paybackYears[0]} to {b.paybackYears[1]} years
            </dd>
          </>
        )}
      </dl>

      <ul className="wb-assumptions">
        {b.reasonsToBuy.map((r, i) => (
          <li key={`r${i}`}>{r}</li>
        ))}
        {b.caveats.map((cv, i) => (
          <li key={`c${i}`}>{cv}</li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------------- */

/**
 * The peak / off-peak split, which REPLACES the slab ladder for a time-of-use
 * household.
 *
 * Same visual language, same provenance chips, one deliberate difference: the
 * `--cliff` colour does not appear. There is no cliff. A time-of-use connection
 * has two flat rates and no boundary at all, so the discontinuity the ladder
 * exists to draw simply is not there, and borrowing its colour would say
 * something untrue in the one visual channel this page reserves for exactly one
 * meaning.
 *
 * The headline is the gap between the rates, because that is the lever.
 */
function TouSplit({ tou }: { tou: NonNullable<Extract<AdviceResult, { ok: true }>['tou']> }) {
  const pct = (v: number) => Math.round(v * 100);
  return (
    <div className="wb-tou">
      <div className="wb-tou__bar" role="img" aria-label={`${pct(tou.offPeakShare)} percent off-peak`}>
        <span className="wb-tou__seg wb-tou__seg--off" style={{ width: `${pct(tou.offPeakShare)}%` }} />
        <span className="wb-tou__seg wb-tou__seg--peak" style={{ width: `${pct(tou.peakShare)}%` }} />
      </div>

      <dl className="wb-tou__rows">
        <div className="wb-tou__row">
          <dt>
            Off-peak <span className="ur">کم قیمت اوقات</span>
          </dt>
          <dd>
            {tou.offPeakUnits} units
            <span className="wb-tou__amount">Rs {Math.round(tou.offPeakChargePkr).toLocaleString('en-PK')}</span>
            <Prov p="derived" />
          </dd>
        </div>
        <div className="wb-tou__row wb-tou__row--peak">
          <dt>
            Peak <span className="ur">مہنگے اوقات</span>
          </dt>
          <dd>
            {tou.peakUnits} units
            <span className="wb-tou__amount">Rs {Math.round(tou.peakChargePkr).toLocaleString('en-PK')}</span>
            <Prov p="derived" />
          </dd>
        </div>
      </dl>

      <p className="wb-tou__lever">
        Every unit you move out of peak saves{' '}
        <strong>Rs {tou.shiftValuePkrPerUnit.toFixed(2)}</strong>.
        <Prov p="derived" />
      </p>
      <p className="wb-hint">
        You are paying about Rs {tou.blendedRatePkrPerUnit.toFixed(2)} a unit overall, worked out from your
        own two meter rows rather than from an average.
        <Prov p="derived" />
      </p>
      {tou.caveats.map((c, i) => (
        <p className="wb-hint" key={i}>
          {c}
        </p>
      ))}
    </div>
  );
}

/**
 * Hand a question to the chat.
 *
 * One call, at every width. It used to fire the event AND navigate to
 * /bill/chat on a narrow screen, because below 60rem no panel was mounted to
 * hear it. The chat is now a launcher that exists on every screen size, so
 * there is nowhere to navigate to: `requestHandoff` buffers the request, the
 * launcher opens, and the panel drains the buffer as it mounts. Nobody leaves
 * the page and nobody loses their results.
 */
function handoff(detail: HandoffDetail): void {
  requestHandoff(detail);
}

/**
 * "Ask about this" beside a section.
 *
 * Prefills rather than sends. The reader sees the exact question sitting in the
 * composer and presses Ask themselves - one click is not consent to spend money
 * on their behalf, and a question they can edit first is a better question.
 */
function AskAbout({ question, label = 'Ask about this' }: { question: string; label?: string }) {
  return (
    <button
      type="button"
      className="wb-askabout"
      onClick={() => handoff({ prefill: question })}
    >
      {label}
    </button>
  );
}

export default function Results({ result }: { result: Extract<AdviceResult, { ok: true }> }) {

  /* Written as soon as there are results, not only when the handoff button is
     pressed. At the wide breakpoint that button is hidden - the chat is already
     in the column beside this one - so hanging the handoff off a click would
     leave the on-screen conversation asking for figures the user can see on the
     left. `writeContext` announces itself, so that panel picks it up. */
  useEffect(() => {
    writeContext(contextFromRequest(result.request));
  }, [result]);
  const { request, effective, headroom, tou, breakdown, actions, solar, storage, loadAssumed } =
    result;
  const c = solar.comparison;

  // Show the numbers for whichever path the verdict actually points at. Showing
  // both sets in full would ask the reader to pick, which is the job the
  // verdict just did for them.
  const chosen = c.recommendedPath === 'independent' ? solar.independent : solar.gridTied;
  const rec = c.recommendedPath ? chosen.recommended : null;
  const assumptions = chosen.assumptions;
  const flags = chosen.eligibility.filter((f) => f.severity !== 'check_with_disco');
  const verdictIsNo = c.recommendedPath === null;

  // Only worth a side-by-side when the two paths differ in what they allow.
  const both =
    solar.gridTied.recommended !== null &&
    solar.independent.recommended !== null &&
    solar.gridTied.recommended.kwp !== solar.independent.recommended.kwp;

  const batteryOption = storage?.best?.battery ? storage.best : (storage?.reliabilityOnly ?? null);

  return (
    <div>
      {/* Said once, at the top, when a figure underneath rests on a guess.
          Every other number on this page carries a chip saying what it is built
          from; the fixed charge is the one that can be built from an assumption
          the household made by skipping a question, and it would otherwise be
          the only unlabelled assumption on the screen. */}
      {loadAssumed && (
        <p className="wb-assumed">
          Your sanctioned load was not given, so the fixed charge here assumes{' '}
          <strong>{request.sanctionedLoadKw} kW</strong>, the usual figure for a home. It is
          printed on your bill as SAN LOAD, and it changes the fixed charge only - not where your
          units go.
        </p>
      )}

      {/* --- where you stand --------------------------------------------- */}
      <section className="wb-section">
        <div className="wb-sechead">
          <h2>Where you stand this month</h2>
          <AskAbout question="Where do I stand on the slabs this month, and what happens if I go up one?" />
        </div>

        {/* Above 34rem the ladder sits beside the figure rather than under it.
            They are one thought - here is your number, here is the staircase it
            sits on - and stacking them puts a scroll between the two halves. */}
        <div className="wb-standing">
        <div className="wb-card" style={{ marginBottom: '0.75rem' }}>
          <p className="wb-label">
            <span>Units on your bill</span>
            <span className="ur">یونٹ</span>
          </p>
          <p className="wb-figure wb-figure--hero" style={{ margin: '0.25rem 0 0' }}>
            {request.monthlyUnits}
            <Prov p="measured" />
          </p>
          {effective && (
            <p className="wb-hint" style={{ marginTop: '0.5rem' }}>
              You are paying about <strong>Rs {effective.effectiveRatePkrPerUnit.toFixed(2)} per unit</strong>{' '}
              all in, including taxes. That is your bill divided by your units, so it is the one figure
              on this page taken straight from your own paper.
              <Prov p="measured" />
            </p>
          )}
        </div>

        {tou ? (
          <TouSplit tou={tou} />
        ) : (
          headroom && (
            <SlabLadder
              units={request.monthlyUnits}
              statusApplied={headroom.statusApplied}
              nextBoundary={headroom.nextBoundaryUnits}
              unitsToBoundary={headroom.unitsToBoundary}
              costOfCrossing={headroom.costOfCrossingPkr}
              isCliff={headroom.isProtectedCliff || headroom.nextBoundaryUnits !== null}
            />
          )
        )}
        </div>

        {headroom && headroom.dailyBudgetToStayUnder !== null && (
          <p className="wb-hint" style={{ marginTop: '0.625rem' }}>
            With {headroom.daysRemaining} days left in this cycle, staying under the next boundary
            means about <strong>{headroom.dailyBudgetToStayUnder.toFixed(1)} units a day</strong>.
            {headroom.projectedCycleUnits !== null && (
              <>
                {' '}
                At your current pace you will finish around{' '}
                <strong>{Math.round(headroom.projectedCycleUnits)} units</strong>.
              </>
            )}
            <Prov p="derived" />
          </p>
        )}
      </section>

      {/* --- where the units go ------------------------------------------ */}
      {breakdown && breakdown.items.length > 0 && (
        <section className="wb-section">
          <div className="wb-sechead">
            <h2>Where your units go</h2>
            <AskAbout question="Which of my appliances is costing me the most, and why?" />
          </div>
          <ul className="wb-bars">
            {breakdown.items.map((i) => (
              <li
                key={i.id}
                className={`wb-bar${i.seasonFactor === 0 ? ' wb-bar--out-of-season' : ''}`}
              >
                <div className="wb-bar__row">
                  <span>
                    {i.label}
                    {i.count > 1 && ` \u00d7 ${i.count}`}
                    {/* Greyed rather than hidden, so the user can see it was
                        considered and excluded instead of wondering whether
                        the form lost it. */}
                    {i.seasonFactor === 0 && (
                      <span className="wb-bar__season">not in this month</span>
                    )}
                  </span>
                  <span className="wb-bar__kwh">{Math.round(i.monthlyKwh)} units</span>
                </div>
                <div className="wb-bar__track">
                  <div
                    className="wb-bar__fill"
                    style={{ width: `${Math.round(i.shareOfEstimate * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="wb-hint" style={{ marginTop: '0.625rem' }}>
            Adds up to about {Math.round(breakdown.estimatedMonthlyKwh)} units against the{' '}
            {request.monthlyUnits} on your bill.
            <Prov p="estimated" />
          </p>
          {breakdown.caveats.map((c, i) => (
            <p className="wb-hint" key={i}>
              {c}
            </p>
          ))}
        </section>
      )}

      {/* --- actions ------------------------------------------------------ */}
      {actions.length > 0 && (
        <section className="wb-section">
          <div className="wb-sechead">
            <h2>What is worth doing</h2>
            <AskAbout question="Of these changes, which one should I do first and what would it save me?" />
          </div>
          <ul className="wb-actions">
            {actions.map((a) => (
              <li
                key={a.id}
                className={`wb-action${a.crossesBoundaryDownward ? ' wb-action--crosses' : ''}`}
              >
                <div className="wb-action__top">
                  <span className="wb-action__label">{a.label}</span>
                  <span className="wb-action__save">{rs(a.monthlySavingPkr)}/mo</span>
                </div>
                <p className="wb-action__meta">
                  <span className="wb-kind">{a.kind}</span>
                  about {Math.round(a.unitsSavedPerMonth)} units a month
                  {a.costPkr && ` \u00b7 costs ${rs(a.costPkr[0])} to ${rs(a.costPkr[1])}`}
                  {a.paybackMonths &&
                    ` \u00b7 pays back in ${Math.round(a.paybackMonths[0])} to ${Math.round(
                      a.paybackMonths[1],
                    )} months`}
                  <Prov p="estimated" />
                </p>
                {a.crossesBoundaryDownward && (
                  <p className="wb-action__meta" style={{ color: 'var(--cliff)', fontWeight: 600 }}>
                    This one alone drops you into a cheaper band, which is why it is worth more than
                    the units suggest.
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* --- solar -------------------------------------------------------- */}
      <section className="wb-section">
        <div className="wb-sechead">
          <h2>Solar, honestly</h2>
          <AskAbout question="Explain this solar verdict for my house. Why that size, and how long until it pays for itself?" />
        </div>

        {/* The verdict comes before any number. A reader who has never bought
            solar wants to be told whether to do this, not handed a table. */}
        <div className={`wb-verdict${verdictIsNo ? ' wb-verdict--no' : ''}`}>
          <p className="wb-verdict__lede">{c.headline}</p>
          <p className="wb-verdict__ur ur">{c.headlineUr}</p>
          {c.body.map((line, i) => (
            <p className="wb-verdict__body" key={i}>
              {line}
            </p>
          ))}
        </div>

        {c.grandfathering && <Grandfathering g={c.grandfathering} />}

        {rec && (
          <>
            <p className="wb-figure wb-figure--sun">
              {rec.kwp} kW
              <Prov p="estimated" />
            </p>
            <dl className="wb-spec">
              <dt>Pays back in</dt>
              <dd>
                {rec.paybackYears[0]} to {rec.paybackYears[1]} years
              </dd>
              <dt>Costs</dt>
              <dd>
                {rs(rec.upfrontCostPkr[0])} to {rs(rec.upfrontCostPkr[1])}
              </dd>
              <dt>Saves</dt>
              <dd>{rs(rec.annualNetBenefitPkr)} a year</dd>
              <dt>Your house uses</dt>
              <dd>{Math.round(rec.annualSelfConsumptionRatio * 100)}% of what it makes</dd>
            </dl>
          </>
        )}

        {/* Both paths, side by side, whenever both produce an answer. The
            comparison is the point: one sells power back and needs permission,
            the other does not and wastes its surplus. */}
        {both && (
          <div className="wb-paths">
            <PathCard
              title="Sells power back"
              titleUr="گرڈ سے منسلک"
              note="Needs a three-phase connection and an application to your electricity company."
              size={solar.gridTied.recommended}
              chosen={c.recommendedPath === 'grid_tied'}
            />
            <PathCard
              title="Just runs your house"
              titleUr="صرف گھر کے لیے"
              note="No application, no waiting. Anything the house is not using at that moment is wasted."
              size={solar.independent.recommended}
              chosen={c.recommendedPath === 'independent'}
            />
          </div>
        )}

        {flags.length > 0 && (
          <ul className="wb-flags">
            {flags.map((f) => (
              <li key={f.code} className={`wb-flag wb-flag--${f.severity}`}>
                <span className="wb-flag__code">
                  {f.severity === 'blocking' ? 'Stop' : 'Before you commit'}
                </span>
                {f.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* --- battery ------------------------------------------------------ */}
      {batteryOption?.battery && (
        <Battery
          option={batteryOption}
          batteryFree={storage!.batteryFree}
          reliabilityOnly={batteryOption === storage!.reliabilityOnly}
        />
      )}

      {/* --- assumptions --------------------------------------------------

          Folded, not deleted. Every figure above rests on this list and it has
          to stay reachable from the results themselves - but it is a list of
          modelling choices, and putting it open on the page between someone and
          their answer taught them nothing except that the page is long. It
          opens in one press, and it is still in the document for anyone who
          prints or searches the page. */}
      <details className="wb-fold wb-fold--inline">
        <summary>What this answer assumes ({assumptions.length})</summary>
        <div className="wb-fold__body">
          <ul className="wb-assumptions">
            {assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      </details>

      {/* The handoff.

          The figures already reached the chat the moment these results
          rendered - see the effect above - so this button is not what makes the
          transfer happen. What it does is make the transfer VISIBLE: it puts a
          message in the transcript, in the household's own words, saying
          exactly what was handed over. That was the gap. A silent transfer is
          indistinguishable from no transfer at all, and the assistant then
          looks like it forgot a bill the reader can see on the left.

          No longer hidden on wide screens. There the chat is the column beside
          this one, so the click writes into a conversation already on screen
          rather than navigating anywhere. */}
      <div className="wb-handoff">
        <button
          type="button"
          className="wb-submit"
          onClick={() => {
            const ctx = contextFromRequest(result.request);
            handoff({ message: contextSummaryMessage(ctx) });
          }}
        >
          Ask about these figures
        </button>
        <p className="wb-hint">
          Opens the assistant with everything above already in it: your units, your load, your
          appliances. You never type them twice, and it stays in this browser tab until you close
          it.
        </p>
      </div>

      {/* Shortened, not softened. The full paragraph now sits in the fold at
          the foot of the page, where it can be read properly; what has to stay
          attached to the figures themselves is the claim, and the claim is the
          first sentence. Cutting it entirely because it appears elsewhere would
          be the one edit on this page that is not allowed. */}
      <p className="wb-disclaimer">
        <strong>These are estimates, not a check of your bill.</strong> Built from the notified
        tariff and typical equipment ratings, never from a reading of your meter. If you think your
        bill is wrong, that is a matter for your DISCO.
      </p>
    </div>
  );
}
