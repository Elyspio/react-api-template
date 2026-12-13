function Assert-ReleaseTag([string] $Tag) {
    $stamp = [datetime]::MinValue
    if (-not [datetime]::TryParseExact($Tag, 'yyyy.MM.dd.HHmm', [cultureinfo]::InvariantCulture,
        [Globalization.DateTimeStyles]::None, [ref]$stamp) -or
        $stamp.ToString('yyyy.MM.dd.HHmm', [cultureinfo]::InvariantCulture) -cne $Tag) {
        throw 'Use an existing calendar date and time, for example 2026.12.13.1430.'
    }
}
