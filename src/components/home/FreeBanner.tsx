import Image from 'next/image'
import { SHELL } from '@/components/site/Page'
import { Check } from '@/components/ui/icons'

const POINTS = ['Answer key for every PYQ', 'OPPE PYQs for practice', 'Video solutions for recent PYQs']

/**
 * The price, said once and plainly: a lime card with the founder standing at
 * its right, his head above its top edge. The same lime in both themes (the
 * --promo-* colours in globals.css). On a phone he stands under
 * the words instead of beside them.
 */
export function FreeBanner() {
  return (
    <section className={`${SHELL} pt-0 pb-14 sm:pt-20`}>
      <div
        className="relative rounded-[28px] text-(--promo-ink) shadow-[0_18px_40px_-24px_rgba(20,60,10,0.45)]"
        style={{ backgroundImage: 'linear-gradient(100deg, var(--promo-from) 0%, var(--promo-to) 100%)' }}
      >
        <div className="relative z-10 px-6 pt-7 pb-2 sm:py-10 sm:pr-[20rem] sm:pl-10 lg:pr-[28rem]">
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3">
            <p className="text-[4.5rem] leading-none font-medium tracking-[-0.04em] sm:text-[5.5rem]">₹0</p>
            <div className="min-w-0 max-w-[24rem]">
            <p className="text-[1.375rem] leading-snug font-medium sm:text-[1.625rem]">
              for every IITM BS PYQ, with video solutions
            </p>
            <p className="mt-2 max-w-[31ch] text-[0.9375rem] leading-snug text-(--promo-muted)">
              Learn with the leading EdTech platform, trusted by millions of students.
            </p>
            </div>
          </div>
          <hr className="my-6 border-(--promo-rule)" />
          <ul className="grid min-w-0 gap-y-3 text-[0.9375rem] text-(--promo-muted) sm:flex sm:flex-wrap sm:gap-x-7">
            {POINTS.map((point) => (
              <li key={point} className="flex min-w-0 items-start gap-2">
                <Check className="h-5 w-5 shrink-0 text-(--promo-ink)" aria-hidden />
                <span className="min-w-0 break-words">{point}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Beside the words, rising above the card. */}
        <Image
          src="/art/home/founder.webp"
          alt="The founder of Quiz Space"
          width={476}
          height={720}
          unoptimized
          className="pointer-events-none absolute right-6 bottom-0 hidden h-[calc(100%+7.5rem)] w-auto sm:block lg:right-14"
        />
        {/* Under the words on a phone. */}
        <Image
          src="/art/home/founder.webp"
          alt=""
          aria-hidden
          width={476}
          height={720}
          unoptimized
          className="mx-auto block h-80 w-auto sm:hidden"
        />
      </div>
    </section>
  )
}
