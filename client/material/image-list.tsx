import styled from 'styled-components'

export default styled.div<{ $columnCount?: number; $padding?: number; $minColumnWidth?: number }>`
  display: grid;
  grid-template-columns: ${({ $columnCount = 3, $padding = 4, $minColumnWidth }) => {
    if (!$minColumnWidth) return `repeat(${$columnCount}, 1fr)`
    const width = `(100% - ${($columnCount - 1) * $padding}px) / ${$columnCount}`
    return `repeat(auto-fill, minmax(min(100%, max(${$minColumnWidth}px, ${width})), 1fr))`
  }};
  grid-auto-rows: 1fr;
  grid-gap: ${props => `${props.$padding ?? 4}px`};

  // A trick to keep grid items at 1:1 aspect ratio while having variable widths
  &::before {
    content: '';
    width: 0;
    padding-bottom: 100%;
    grid-row: 1 / 1;
    grid-column: 1 / 1;
  }

  & > *:first-child {
    grid-row: 1 / 1;
    grid-column: 1 / 1;
  }
`
