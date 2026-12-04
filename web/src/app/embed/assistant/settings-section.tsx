import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { AssistantClient, AssistantOverview } from './client';
import { type Notice, NoticeLine, Section, errorNotice } from './section';

/** The assistant's model, instructions and skills; the first save creates it. */
export default function SettingsSection({
  client,
  overview,
  onChanged,
}: {
  client: AssistantClient;
  overview: AssistantOverview;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const { assistant, models, skills } = overview;
  const [modelUuid, setModelUuid] = useState(assistant?.model_uuid ?? '');
  const [prompt, setPrompt] = useState(assistant?.system_prompt ?? '');
  const [chosen, setChosen] = useState<string[]>(assistant?.skills ?? []);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // The saved model or a skill may since have been removed by an administrator.
  const modelKnown = models.some((model) => model.uuid === modelUuid);

  async function save() {
    setSaving(true);
    setNotice(null);
    try {
      await client.save({
        model_uuid: modelUuid,
        system_prompt: prompt,
        skills: chosen.filter((name) =>
          skills.some((skill) => skill.name === name),
        ),
      });
      await onChanged();
      setNotice({
        text: assistant
          ? 'embedAssistant.settings.saved'
          : 'embedAssistant.settings.created',
      });
    } catch (error) {
      setNotice(errorNotice(error, 'embedAssistant.settings.badRequest'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      title={t('embedAssistant.settings.title')}
      description={t('embedAssistant.settings.description')}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="assistant-model">
          {t('embedAssistant.settings.model')}
        </Label>
        {models.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('embedAssistant.settings.noModels')}
          </p>
        ) : (
          <Select
            value={modelKnown ? modelUuid : ''}
            onValueChange={setModelUuid}
          >
            <SelectTrigger id="assistant-model" className="w-full">
              <SelectValue
                placeholder={t('embedAssistant.settings.modelPlaceholder')}
              />
            </SelectTrigger>
            <SelectContent>
              {models.map((model) => (
                <SelectItem key={model.uuid} value={model.uuid}>
                  {model.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="assistant-prompt">
          {t('embedAssistant.settings.prompt')}
        </Label>
        <Textarea
          id="assistant-prompt"
          rows={6}
          value={prompt}
          placeholder={t('embedAssistant.settings.promptPlaceholder')}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          {t('embedAssistant.settings.skills')}
        </span>
        {skills.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('embedAssistant.settings.noSkills')}
          </p>
        ) : (
          skills.map((skill) => (
            <label
              key={skill.name}
              className="flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm"
            >
              <Checkbox
                className="mt-0.5"
                checked={chosen.includes(skill.name)}
                onCheckedChange={(checked) =>
                  setChosen((list) =>
                    checked === true
                      ? [...list, skill.name]
                      : list.filter((name) => name !== skill.name),
                  )
                }
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="font-medium">{skill.display_name}</span>
                {skill.description && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {skill.description}
                  </span>
                )}
              </span>
            </label>
          ))
        )}
      </div>

      <NoticeLine notice={notice} />
      <div className="flex justify-end">
        <Button size="sm" disabled={saving || !modelKnown} onClick={save}>
          {saving && <Loader2 className="animate-spin" />}
          {t(
            assistant
              ? 'embedAssistant.settings.save'
              : 'embedAssistant.settings.create',
          )}
        </Button>
      </div>
    </Section>
  );
}
