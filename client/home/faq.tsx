import * as React from 'react'
import { useLayoutEffect, useRef } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import styled from 'styled-components'
import { STARCRAFT_DOWNLOAD_URL } from '../../common/constants'
import { MaterialIcon } from '../icons/material/material-icon'
import { CenteredContentContainer } from '../styles/centered-container'
import { styledWithAttrs } from '../styles/styled-with-attrs'
import { bodyLarge, headlineMedium, titleMedium } from '../styles/typography'
import { BottomLinks } from './bottom-links'

const makeQuestionId = (question: string) => {
  return encodeURIComponent(question.replace(/\s/g, '-').replace('?', ''))
}

const QuestionSectionRoot = styled.div`
  padding-block: 24px;
  padding-right: 16px;
  border-bottom: 1px solid var(--theme-outline);

  @media screen and (max-width: 980px) {
    padding: 16px;
  }
`

const QuestionContainer = styled.div`
  display: flex;
  flex-direction: row;
  align-items: center;
`

const StyledQuestionIcon = styledWithAttrs(MaterialIcon, {
  icon: 'help',
  size: 32,
  filled: false,
})`
  flex-shrink: 0;
  margin-left: 16px;
  margin-right: 16px;

  display: inline-block;
  color: var(--theme-on-surface-variant);

  @media screen and (max-width: 980px) {
    margin-left: 0px;
  }
`

const QuestionText = styled.div`
  ${titleMedium};
  margin: 0;
  display: inline-block;

  color: var(--theme-on-surface-variant);
  vertical-align: middle;

  @media screen and (max-width: 980px) {
    line-height: 32px;
  }
`

const AnswerText = styled.div`
  ${bodyLarge};
  margin: 8px 0 0 64px;

  color: var(--theme-on-surface);
  font-weight: 300;

  & > p {
    line-height: inherit;
  }

  & > p:first-child {
    margin-top: 0;
  }

  & ul {
    margin: 0;
    padding: 0;
  }

  & li {
    margin-left: 1em;
  }

  @media screen and (max-width: 980px) {
    margin-left: 64px;
  }
`

function QuestionSection({ question, answer }: { question: string; answer: React.ReactNode }) {
  return (
    <QuestionSectionRoot id={makeQuestionId(question)}>
      <QuestionContainer>
        <StyledQuestionIcon />
        <QuestionText>{question}</QuestionText>
      </QuestionContainer>
      <AnswerText>{answer}</AnswerText>
    </QuestionSectionRoot>
  )
}

function FragmentLink({
  to,
  fragment,
  children,
}: {
  to: string
  fragment: string
  children: React.ReactNode
}) {
  return <a href={`${to}#${fragment}`}>{children}</a>
}

const Root = styled(CenteredContentContainer).attrs({ $targetWidth: 860 })`
  & * {
    user-select: text;
  }
`

const FaqToc = styled.div`
  ${bodyLarge};
  padding: 48px 0;

  display: flex;
  flex-direction: column;
  align-items: center;

  line-height: 1.5;
  border-bottom: 1px solid var(--theme-outline);

  @media screen and (max-width: 980px) {
    padding: 32px 16px;
  }
`

const FaqTitle = styled.div`
  ${headlineMedium}
`

export function Faq() {
  const { t } = useTranslation()
  const lastHash = useRef<string>(undefined)

  useLayoutEffect(() => {
    const onHashChange = () => {
      if (lastHash.current !== location.hash) {
        if (location.hash !== '' || lastHash.current !== undefined) {
          let id = location.hash.slice(1)
          id = id === '' ? 'faqToc' : id
          const element = document.getElementById(id)

          if (element) {
            element.scrollIntoView()
          }
        }
        lastHash.current = location.hash
      }
    }
    onHashChange()

    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const questions = [
    {
      question: t(
        'landing.faq.supportedStarcraftVersionQuestion',
        'What version of StarCraft does Unspire support?',
      ),
      answer: (
        <p key='p1'>
          <Trans t={t} i18nKey='landing.faq.supportedStarcraftVersionAnswer'>
            Unspire supports the latest version of StarCraft: Remastered. You can download the free
            version of StarCraft: Remastered from the{' '}
            <a href={STARCRAFT_DOWNLOAD_URL} target='_blank' rel='nofollow noreferrer noopener'>
              Battle.net launcher
            </a>
            . Any purchased addons (such as HD graphics) will be usable on Unspire.
          </Trans>
        </p>
      ),
    },
    {
      question: t(
        'landing.faq.officialSupportQuestion',
        'Is Unspire developed with the support of Blizzard?',
      ),
      answer: (
        <p key='p1'>
          <Trans t={t} i18nKey='landing.faq.officialSupportAnswer'>
            No, Unspire is a project developed by passionate community members, and has no official
            support or acknowledgement from Blizzard.
          </Trans>
        </p>
      ),
    },
    {
      question: t(
        'landing.faq.systemRequirementsQuestion',
        'What are the system requirements to play on Unspire?',
      ),
      answer: (
        <Trans t={t} i18nKey='landing.faq.systemRequirementsAnswer'>
          <p key='p1'>
            Our system requirements are mainly driven by those of{' '}
            <a
              href='https://us.battle.net/support/en/article/28438'
              target='_blank'
              rel='nofollow noopener'>
              StarCraft: Remastered
            </a>
            , but in brief:
          </p>
          <ul key='u1'>
            <li>A computer running Windows 10 or later</li>
            <li>2GB RAM</li>
            <li>NVIDIA GeForce 6800 (256MB) or ATI Radeon X1600 Pro (256MB) or better</li>
            <li>A StarCraft: Remastered installation, patched to the latest version</li>
          </ul>
        </Trans>
      ),
    },
    {
      question: t(
        'landing.faq.hotkeyCustomizationQuestion',
        'Is hotkey customization allowed or provided?',
      ),
      answer: (
        <span>
          <Trans t={t} i18nKey='landing.faq.hotkeyCustomizationAnswer'>
            Yes, we support customized hotkeys, but we do not currently have a hotkey editor. If you
            want to use customized hotkeys, launch StarCraft: Remastered through the Blizzard
            launcher and customize them there first. After doing so, future launches through Unspire
            will use those hotkeys.
          </Trans>
        </span>
      ),
    },
    {
      question: t('landing.faq.linuxSupportQuestion', 'Does Unspire work on Linux or MacOS?'),
      answer: (
        <Trans t={t} i18nKey='landing.faq.linuxSupportAnswer'>
          <p key='p1'>This is not currently something that we have official support for.</p>
        </Trans>
      ),
    },
  ]

  return (
    <Root>
      <FaqToc id={'faqToc'}>
        <FaqTitle>{t('landing.faq.title', 'Frequently Asked Questions')}</FaqTitle>
        <ul>
          {questions.map((q, i) => (
            <li key={`link-${i}`}>
              <FragmentLink to='/faq' fragment={makeQuestionId(q.question)}>
                {q.question}
              </FragmentLink>
            </li>
          ))}
        </ul>
      </FaqToc>
      {questions.map((q, i) => (
        <QuestionSection question={q.question} answer={q.answer} key={`question-${i}`} />
      ))}
      <BottomLinks />
    </Root>
  )
}
