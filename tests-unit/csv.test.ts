/** Tests CSV (Phase 2 §3.1 + interdit 22 : injection formules Excel). */
import { describe, it, expect } from 'vitest'
import { csvCell, csvBuild, exportFileName, parseImportCsv, splitCsvLine } from '@/lib/hpp-csv'

describe('hpp-csv', () => {
  it('cellule simple inchangée', () => expect(csvCell('ABC')).toBe('ABC'))
  it('null/undefined → vide', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
  })
  it('injection formule = préfixée par apostrophe', () => expect(csvCell('=CMD(1)')).toBe("'=CMD(1)"))
  it('injection formule + et - préfixées', () => {
    expect(csvCell('+SUM(A1)')).toBe("'+SUM(A1)")
    expect(csvCell('-1+1')).toBe("'-1+1")
  })
  it('cellule avec guillemets + injection → préfixe et doublement', () => expect(csvCell('=CMD("rm")')).toBe(`"'=CMD(""rm"")"`))
  it('injection formule @ préfixée', () => expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)"))
  it('signe = au milieu du texte : pas de préfixe nécessaire', () => expect(csvCell('B=ta')).toBe('B=ta'))
  it('virgule → guillemets', () => expect(csvCell('A,B')).toBe('"A,B"'))
  it('guillemets doublés', () => expect(csvCell('He said "hi"')).toBe('"He said ""hi"""'))
  it('retour ligne → guillemets', () => expect(csvCell('l1\nl2')).toBe('"l1\nl2"'))
  it('nombres et dates', () => {
    expect(csvCell(42)).toBe('42')
    expect(csvCell(new Date('2026-01-02T03:04:05Z'))).toContain('2026')
  })

  it('csvBuild : header + 2 lignes, CRLF final', () => {
    const csv = csvBuild(['id', 'nom'], [['1', 'Alpha'], ['2', 'B=ta']])
    const lines = csv.trim().split('\r\n')
    expect(lines[0]).toBe('id,nom')
    expect(lines[1]).toBe('1,Alpha')
    expect(lines[2]).toBe('2,B=ta')
  })

  it('exportFileName format clients-YYYYMMDD-HHMMSS.csv', () => {
    expect(exportFileName('clients', new Date(2026, 0, 2, 3, 4, 5))).toBe('clients-20260102-030405.csv')
  })

  it('splitCsvLine respecte les guillemets', () => {
    expect(splitCsvLine('a,"b,c","d""e"')).toEqual(['a', 'b,c', 'd"e'])
  })

  describe('parseImportCsv', () => {
    it('header obligatoire nom/email/phone + lignes valides', () => {
      const r = parseImportCsv('nom,email,phone\nAlpha,alpha@x.cd,+243900000001\nBeta,beta@x.cd,')
      expect(r.rows).toHaveLength(2)
      expect(r.rows[0]).toEqual({ nom: 'Alpha', email: 'alpha@x.cd', phone: '+243900000001' })
    })
    it('header sans colonne nom → erreur', () => {
      const r = parseImportCsv('email,phone\na@x.cd,1')
      expect(r.rows).toHaveLength(0)
      expect(r.errors[0]).toContain('nom')
    })
    it('email invalide → ligne rejetée avec erreur', () => {
      const r = parseImportCsv('nom,email\nAlpha,pas-un-email')
      expect(r.rows).toHaveLength(0)
      expect(r.errors[0]).toContain('email invalide')
    })
    it('nom vide → ligne ignorée', () => {
      const r = parseImportCsv('nom,email\n,ghost@x.cd')
      expect(r.rows).toHaveLength(0)
      expect(r.errors[0]).toContain('nom vide')
    })
    it('fichier vide → erreur', () => {
      expect(parseImportCsv('').errors.length).toBeGreaterThan(0)
    })
    it('email normalisé en minuscules', () => {
      const r = parseImportCsv('nom,email\nAlpha,UPPER@X.CD')
      expect(r.rows[0].email).toBe('upper@x.cd')
    })
  })
})
