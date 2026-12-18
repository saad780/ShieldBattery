import { useTranslation } from 'react-i18next'
import styled from 'styled-components'
import { useSelfUser } from '../auth/auth-utils'
import { FilledButton, OutlinedButton } from '../material/button'
import { push } from '../navigation/routing'
import { bodyLarge, bodyMedium, displayMedium, labelLarge, titleMedium } from '../styles/typography'

const Page = styled.main`
  height: 100%;
  overflow: auto;
  padding: 36px max(5%, 24px);
  background: radial-gradient(ellipse at 70% 0%, #152942, transparent 58%);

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
  border-radius: 12px;
  border: 1px solid #305063;
  padding: 36px;
  background: linear-gradient(115deg, #192a42 25%, #153b4b 100%);

  &::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    background:
      radial-gradient(circle at 79% 39%, #96f8df 0 3px, #3bcbba55 4px 8px, transparent 9px),
      radial-gradient(circle at 84% 60%, #96f8df 0 3px, #3bcbba55 4px 8px, transparent 9px),
      radial-gradient(circle at 92% 27%, #ffcc73 0 3px, #efb95155 4px 8px, transparent 9px),
      repeating-radial-gradient(
        circle at 79% 39%,
        transparent 0 35px,
        #75eed74a 36px,
        transparent 37px
      ),
      repeating-linear-gradient(90deg, #72eed51a 0 1px, transparent 1px 32px),
      repeating-linear-gradient(0deg, #72eed51a 0 1px, transparent 1px 32px);
    mask-image: linear-gradient(to right, transparent 40%, black 80%);
  }
  & h1 {
    ${displayMedium};
    margin: 8px 0;
    font-weight: 700;
  }
  & p {
    ${bodyLarge};
    margin: 0 0 24px;
    max-width: min(460px, 65%);
    color: #d3deeb;
  }
  & header {
    ${labelLarge};
    letter-spacing: 1.8px;
    color: #81ecd3;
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
    &::before {
      opacity: 0.28;
    }
  }
`
const Controls = styled.section`
  & h2 {
    ${titleMedium};
    margin: 26px 0 14px;
  }
  & dl {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
  }
  & dl div {
    background: var(--theme-container-low);
    border-radius: 8px;
    padding: 16px;
  }
  & dt {
    ${titleMedium};
    color: #81ecd3;
  }
  & dd {
    ${bodyMedium};
    margin: 6px 0 0;
    color: var(--theme-on-surface-variant);
  }
`

export function RallyHome() {
  const self = useSelfUser()
  const { t } = useTranslation()
  return (
    <Page>
      <Hero>
        <header>{t('rallyroom.home.private', 'Private multiplayer')}</header>
        <h1>RallyRoom</h1>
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
          'The host chooses which controls are available. RallyRoom is built on ShieldBattery.',
        )}
      </footer>
    </Page>
  )
}
