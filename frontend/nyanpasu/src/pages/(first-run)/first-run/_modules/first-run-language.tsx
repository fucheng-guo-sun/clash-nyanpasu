import LanguageRounded from '~icons/material-symbols/language-rounded'
import { Button } from '@nyanpasu/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@nyanpasu/ui/dropdown-menu'
import { useLanguage } from '@/components/providers/language-provider'
import { m } from '@/paraglide/messages'
import { Locale, locales } from '@/paraglide/runtime'

export function FirstRunLanguage() {
  const { language, setLanguage } = useLanguage()

  return (
    <DropdownMenu align="end">
      <DropdownMenuTrigger asChild>
        <Button
          data-slot="first-run-language"
          variant="stroked"
          size="sm"
          className="min-h-11"
          aria-label={m.settings_user_interface_language_label()}
        >
          <LanguageRounded className="size-5" aria-hidden="true" />
          {language
            ? m.language(language, { locale: language })
            : m.settings_user_interface_language_label()}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup
          value={language}
          onValueChange={(value) => setLanguage(value as Locale)}
        >
          {Object.entries(locales).map(([key, locale]) => (
            <DropdownMenuRadioItem key={key} value={locale}>
              {m.language(key, { locale })}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
