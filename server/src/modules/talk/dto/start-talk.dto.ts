import { IsString, Matches } from 'class-validator';
import { TALK_TICKET_PATTERN } from '../talk-ticket';

export class StartTalkDto {
  @IsString()
  @Matches(TALK_TICKET_PATTERN)
  streamSessionToken!: string;
}
