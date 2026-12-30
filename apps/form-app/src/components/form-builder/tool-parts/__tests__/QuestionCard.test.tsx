import type React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import QuestionCard from '../QuestionCard';

jest.mock('../../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@dculus/ui', () => ({
  Button: ({ children, onClick, disabled }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button onClick={onClick} disabled={disabled}>{children}</button>,
}));

const purpose = { question: 'What is it for?', options: ['Contact', 'Event'] };
const pages = { question: 'One page?', options: ['Yes', 'No'] };

describe('QuestionCard', () => {
  it('answers a single question with one click', () => {
    const onAnswer = jest.fn();
    render(<QuestionCard questions={[purpose]} active onAnswer={onAnswer} />);
    fireEvent.click(screen.getByText('Event'));
    expect(onAnswer).toHaveBeenCalledWith('Event');
  });

  it('collects both answers before sending two questions', () => {
    const onAnswer = jest.fn();
    render(<QuestionCard questions={[purpose, pages]} active onAnswer={onAnswer} />);
    fireEvent.click(screen.getByText('Contact'));
    expect(screen.getByText('question.send')).toBeDisabled();
    fireEvent.click(screen.getByText('No'));
    fireEvent.click(screen.getByText('question.send'));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith('What is it for? Contact\nOne page? No');
  });

  it('lets the AI decide, and cannot be answered twice', () => {
    const onAnswer = jest.fn();
    const { rerender } = render(<QuestionCard questions={[purpose]} active onAnswer={onAnswer} />);
    fireEvent.click(screen.getByText('question.youDecide'));
    expect(onAnswer).toHaveBeenCalledWith('question.youDecideMessage');
    rerender(<QuestionCard questions={[purpose]} active={false} onAnswer={onAnswer} />);
    expect(screen.queryByText('question.youDecide')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Contact'));
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });
});
