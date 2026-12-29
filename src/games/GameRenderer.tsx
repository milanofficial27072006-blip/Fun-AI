import React from 'react';
import type { GameId, GameResult } from './gameCatalog';
import { TicTacToeGame } from './TicTacToeGame';
import { SnakeGame } from './SnakeGame';
import { Game2048 } from './Game2048';
import { MemoryMatchGame } from './MemoryMatchGame';
import { RockPaperScissorsGame } from './RockPaperScissorsGame';
import { NumberGuessGame } from './NumberGuessGame';

interface GameRendererProps {
  gameId: GameId;
  compact?: boolean;
  highScore: number;
  muted: boolean;
  onToggleMute: () => void;
  onGameComplete: (result: GameResult) => void;
  onClose?: () => void;
}

/** Dispatches any GameId to its playable interactive component. */
export const GameRenderer: React.FC<GameRendererProps> = ({
  gameId,
  compact = false,
  highScore,
  muted,
  onToggleMute,
  onGameComplete,
  onClose,
}) => {
  const props = { compact, highScore, muted, onToggleMute, onGameComplete, onClose };

  switch (gameId) {
    case 'tictactoe':
      return <TicTacToeGame {...props} />;
    case 'snake':
      return <SnakeGame {...props} />;
    case '2048':
      return <Game2048 {...props} />;
    case 'memory':
      return <MemoryMatchGame {...props} />;
    case 'rps':
      return <RockPaperScissorsGame {...props} />;
    case 'guess':
      return <NumberGuessGame {...props} />;
  }
};
