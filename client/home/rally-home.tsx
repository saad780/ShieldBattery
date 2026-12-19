import { useTranslation } from 'react-i18next'
import styled from 'styled-components'
import { useSelfUser } from '../auth/auth-utils'
import Mark from '../logos/logo-no-bg.svg?react'
import Wordmark from '../logos/wordmark.svg?react'
import { FilledButton, OutlinedButton } from '../material/button'
import { push } from '../navigation/routing'
import { bodyLarge, bodyMedium, labelLarge, titleMedium } from '../styles/typography'

const Page = styled.main`
  height: 100%;
  overflow: auto;
  padding: 36px max(5%, 24px);
  background:
    radial-gradient(ellipse 70% 55% at 78% -8%, rgb(116 72 240 / 0.28), transparent 70%),
    radial-gradient(ellipse 40% 30% at 100% 40%, rgb(86 49 194 / 0.12), transparent 70%);

  & > section,
  & > footer {
    max-width: 1000px;
    margin: 0 auto;
  }

  & footer {
    ${bodyMedium};
    margin-top: 24px;
    color: var(--theme-on-surface-variant);
  }
`
const Hero = styled.section`
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border-radius: 14px;
  border: 1px solid rgb(173 149 255 / 0.22);
  padding: 40px 36px 36px;
  background:
    linear-gradient(180deg, rgb(126 240 255 / 0.06), transparent 30%),
    linear-gradient(115deg, #15112a 30%, #211548 100%);
  box-shadow:
    0 0 0 1px rgb(14 11 23 / 0.6),
    0 24px 60px -24px rgb(116 72 240 / 0.45);

  & h1 {
    margin: 14px 0 12px;
    color: var(--theme-on-surface);
    line-height: 0;
  }
  & h1 > svg {
    width: min(340px, 70%);
    height: auto;
    filter: drop-shadow(0 0 18px rgb(126 240 255 / 0.25));
  }
  & p {
    ${bodyLarge};
    margin: 0 0 26px;
    max-width: min(460px, 62%);
    color: #d6cff0;
  }
  & header {
    ${labelLarge};
    letter-spacing: 2.4px;
    color: var(--theme-accent);
    text-transform: uppercase;
  }
  & nav {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
  }
  @media (max-width: 700px) {
    padding: 24px;
    & p {
      max-width: 100%;
    }
  }
`
/**
 * The hero's art: the mark, oversized and half-lit, rising out of a field of thin spires. Purely
 * decorative, behind the hero's content.
 */
const HeroArt = styled.div`
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;

  & > svg {
    position: absolute;
    right: -40px;
    top: 50%;
    width: 380px;
    height: 380px;
    transform: translateY(-50%);
    opacity: 0.22;
    filter: blur(0.3px) drop-shadow(0 0 40px rgb(116 72 240 / 0.9));
  }

  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background:
      linear-gradient(to top, rgb(126 240 255 / 0.14), transparent 60%) right 112px bottom 0 / 2px
        62% no-repeat,
      linear-gradient(to top, rgb(173 149 255 / 0.2), transparent 70%) right 168px bottom 0 / 2px
        44% no-repeat,
      linear-gradient(to top, rgb(126 240 255 / 0.12), transparent 65%) right 236px bottom 0 / 2px
        78% no-repeat,
      linear-gradient(to top, rgb(173 149 255 / 0.16), transparent 70%) right 300px bottom 0 / 2px
        36% no-repeat,
      repeating-linear-gradient(90deg, rgb(173 149 255 / 0.05) 0 1px, transparent 1px 36px);
    mask-image: linear-gradient(to right, transparent 35%, black 85%);
  }

  @media (max-width: 700px) {
    opacity: 0.35;
  }
`
const Controls = styled.section`
  & h2 {
    ${titleMedium};
    margin: 28px 0 14px;
  }
  & dl {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
  }
  & dl div {
    background: var(--theme-container-low);
    border: 1px solid rgb(173 149 255 / 0.1);
    border-radius: 10px;
    padding: 16px;
  }
  & dt {
    ${titleMedium};
    display: inline-block;
    padding: 0 8px;
    border-radius: 6px;
    background: rgb(126 240 255 / 0.1);
    color: var(--theme-accent);
  }
  & dd {
    ${bodyMedium};
    margin: 10px 0 0;
    color: var(--theme-on-surface-variant);
  }
`

export function RallyHome() {
  const self = useSelfUser()
  const { t } = useTranslation()
  return (
    <Page>
      <Hero>
        <HeroArt aria-hidden={true}>
          <Mark />
        </HeroArt>
        <header>{t('rallyroom.home.private', 'Private multiplayer')}</header>
        <h1 aria-label='Unspire'>
          <Wordmark aria-hidden={true} />
        </h1>
        <p>
          {self
            ? t(
                'rallyroom.home.welcome',
                'Host a match with your own controls, or join friends with a lobby code.',
              )
            : t(
                'rallyroom.home.invite',
                'Log in to play with friends. New to this server? Ask the host for a one-time invitation code.',
              )}
        </p>
        <nav>
          {self ? (
            <>
              <FilledButton
                label={t('rallyroom.home.host', 'Host game')}
                onClick={() => push('/play/lobbies/create')}
              />
              <OutlinedButton
                label={t('rallyroom.home.join', 'Browse lobbies')}
                onClick={() => push('/play/lobbies')}
              />
            </>
          ) : (
            <>
              <FilledButton
                label={t('rallyroom.home.login', 'Log in')}
                onClick={() => push('/login')}
              />
              <OutlinedButton
                label={t('rallyroom.home.register', 'Create account')}
                onClick={() => push('/signup')}
              />
            </>
          )}
        </nav>
      </Hero>
      <Controls>
        <h2>{t('rallyroom.home.shortcuts', 'Casual controls')}</h2>
        <dl>
          <div>
            <dt>F2</dt>
            <dd>{t('rallyroom.army', 'Select all army')}</dd>
          </div>
          <div>
            <dt>F3</dt>
            <dd>{t('rallyroom.idle', 'Cycle idle workers')}</dd>
          </div>
          <div>
            <dt>Tab</dt>
            <dd>{t('rallyroom.home.types', 'Cycle unit types')}</dd>
          </div>
          <div>
            <dt>F10</dt>
            <dd>{t('rallyroom.home.menu', 'Customize controls')}</dd>
          </div>
        </dl>
      </Controls>
      <footer>
        {t(
          'rallyroom.home.footer',
          'The host chooses which controls are available. Unspire is built on ShieldBattery.',
        )}
      </footer>
    </Page>
  )
}
