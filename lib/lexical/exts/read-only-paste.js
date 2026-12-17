import { defineExtension, PASTE_COMMAND, COMMAND_PRIORITY_CRITICAL } from 'lexical'

// @lexical/table pastes into a focused table selection even when read-only
export const ReadOnlyPasteExtension = defineExtension({
  name: 'ReadOnlyPasteExtension',
  register: (editor) => editor.registerCommand(PASTE_COMMAND, () => !editor.isEditable(), COMMAND_PRIORITY_CRITICAL)
})
