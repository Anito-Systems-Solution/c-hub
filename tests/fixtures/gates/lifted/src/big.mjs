export function  tally1( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally2( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally3( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally4( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally5( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally6( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally7( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally8( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally9( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally10( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally11( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally12( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally13( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  tally14( rows ,key ){
    const   out = {}
    for ( const row of rows ) {
        const   name = row[ key ]
        out[ name ] = ( out[ name ] || 0 ) + row.amount * row.rate - row.fee
    }
    return Object.keys( out ).sort( ( a , b ) => out[ b ] - out[ a ] )
}

export function  classify( n , m ){
    let label = "none"
    if ( n === 1 ) { label = "c1" }
    if ( m === 1 ) { label = label + "m" }
    if ( n === 2 ) { label = "c2" }
    if ( m === 2 ) { label = label + "m" }
    if ( n === 3 ) { label = "c3" }
    if ( m === 3 ) { label = label + "m" }
    if ( n === 4 ) { label = "c4" }
    if ( m === 4 ) { label = label + "m" }
    if ( n === 5 ) { label = "c5" }
    if ( m === 5 ) { label = label + "m" }
    if ( n === 6 ) { label = "c6" }
    if ( m === 6 ) { label = label + "m" }
    if ( n === 7 ) { label = "c7" }
    if ( m === 7 ) { label = label + "m" }
    if ( n === 8 ) { label = "c8" }
    if ( m === 8 ) { label = label + "m" }
    if ( n === 9 ) { label = "c9" }
    if ( m === 9 ) { label = label + "m" }
    if ( n === 10 ) { label = "c10" }
    if ( m === 10 ) { label = label + "m" }
    if ( n === 11 ) { label = "c11" }
    if ( m === 11 ) { label = label + "m" }
    if ( n === 12 ) { label = "c12" }
    if ( m === 12 ) { label = label + "m" }
    if ( n === 13 ) { label = "c13" }
    if ( m === 13 ) { label = label + "m" }
    if ( n === 14 ) { label = "c14" }
    if ( m === 14 ) { label = label + "m" }
    if ( n === 15 ) { label = "c15" }
    if ( m === 15 ) { label = label + "m" }
    if ( n === 16 ) { label = "c16" }
    if ( m === 16 ) { label = label + "m" }
    if ( n === 17 ) { label = "c17" }
    if ( m === 17 ) { label = label + "m" }
    if ( n === 18 ) { label = "c18" }
    if ( m === 18 ) { label = label + "m" }
    if ( n === 19 ) { label = "c19" }
    if ( m === 19 ) { label = label + "m" }
    if ( n === 20 ) { label = "c20" }
    if ( m === 20 ) { label = label + "m" }
    if ( n === 21 ) { label = "c21" }
    if ( m === 21 ) { label = label + "m" }
    if ( n === 22 ) { label = "c22" }
    if ( m === 22 ) { label = label + "m" }
    if ( n === 23 ) { label = "c23" }
    if ( m === 23 ) { label = label + "m" }
    if ( n === 24 ) { label = "c24" }
    if ( m === 24 ) { label = label + "m" }
    return label
}
export const   value0 = 0
export const   value1 = 1
export const   value2 = 2
export const   value3 = 3
export const   value4 = 4
export const   value5 = 5
export const   value6 = 6
export const   value7 = 7
export const   value8 = 8
export const   value9 = 9
export const   value10 = 10
export const   value11 = 11
export const   value12 = 12
export const   value13 = 13
export const   value14 = 14
export const   value15 = 15
export const   value16 = 16
export const   value17 = 17
export const   value18 = 18
export const   value19 = 19
export const   value20 = 20
export const   value21 = 21
export const   value22 = 22
export const   value23 = 23
export const   value24 = 24
export const   value25 = 25
export const   value26 = 26
export const   value27 = 27
export const   value28 = 28
export const   value29 = 29
export const   value30 = 30
export const   value31 = 31
export const   value32 = 32
export const   value33 = 33
export const   value34 = 34
export const   value35 = 35
export const   value36 = 36
export const   value37 = 37
export const   value38 = 38
export const   value39 = 39
export const   value40 = 40
export const   value41 = 41
export const   value42 = 42
export const   value43 = 43
export const   value44 = 44
export const   value45 = 45
export const   value46 = 46
export const   value47 = 47
export const   value48 = 48
export const   value49 = 49
export const   value50 = 50
export const   value51 = 51
export const   value52 = 52
export const   value53 = 53
export const   value54 = 54
export const   value55 = 55
export const   value56 = 56
export const   value57 = 57
export const   value58 = 58
export const   value59 = 59
export const   value60 = 60
export const   value61 = 61
export const   value62 = 62
export const   value63 = 63
export const   value64 = 64
export const   value65 = 65
export const   value66 = 66
export const   value67 = 67
export const   value68 = 68
export const   value69 = 69
export const   value70 = 70
export const   value71 = 71
export const   value72 = 72
export const   value73 = 73
export const   value74 = 74
export const   value75 = 75
export const   value76 = 76
export const   value77 = 77
export const   value78 = 78
export const   value79 = 79
export const   value80 = 80
export const   value81 = 81
export const   value82 = 82
export const   value83 = 83
export const   value84 = 84
export const   value85 = 85
export const   value86 = 86
export const   value87 = 87
export const   value88 = 88
export const   value89 = 89
export const   value90 = 90
export const   value91 = 91
export const   value92 = 92
export const   value93 = 93
export const   value94 = 94
export const   value95 = 95
export const   value96 = 96
export const   value97 = 97
export const   value98 = 98
export const   value99 = 99
export const   value100 = 100
export const   value101 = 101
export const   value102 = 102
export const   value103 = 103
export const   value104 = 104
export const   value105 = 105
export const   value106 = 106
export const   value107 = 107
export const   value108 = 108
export const   value109 = 109
export const   value110 = 110
export const   value111 = 111
export const   value112 = 112
export const   value113 = 113
export const   value114 = 114
export const   value115 = 115
export const   value116 = 116
export const   value117 = 117
export const   value118 = 118
export const   value119 = 119
export const   value120 = 120
export const   value121 = 121
export const   value122 = 122
export const   value123 = 123
export const   value124 = 124
export const   value125 = 125
export const   value126 = 126
export const   value127 = 127
export const   value128 = 128
export const   value129 = 129
export const   value130 = 130
export const   value131 = 131
export const   value132 = 132
export const   value133 = 133
export const   value134 = 134
export const   value135 = 135
export const   value136 = 136
export const   value137 = 137
export const   value138 = 138
export const   value139 = 139
export const   value140 = 140
export const   value141 = 141
export const   value142 = 142
export const   value143 = 143
export const   value144 = 144
export const   value145 = 145
export const   value146 = 146
export const   value147 = 147
export const   value148 = 148
export const   value149 = 149
export const   value150 = 150
export const   value151 = 151
export const   value152 = 152
export const   value153 = 153
export const   value154 = 154
export const   value155 = 155
export const   value156 = 156
export const   value157 = 157
export const   value158 = 158
export const   value159 = 159
export const   value160 = 160
export const   value161 = 161
export const   value162 = 162
export const   value163 = 163
export const   value164 = 164
export const   value165 = 165
export const   value166 = 166
export const   value167 = 167
export const   value168 = 168
export const   value169 = 169
export const   value170 = 170
export const   value171 = 171
export const   value172 = 172
export const   value173 = 173
export const   value174 = 174
export const   value175 = 175
export const   value176 = 176
export const   value177 = 177
export const   value178 = 178
export const   value179 = 179
export const   value180 = 180
export const   value181 = 181
export const   value182 = 182
export const   value183 = 183
export const   value184 = 184
export const   value185 = 185
export const   value186 = 186
export const   value187 = 187
export const   value188 = 188
export const   value189 = 189
export const   value190 = 190
export const   value191 = 191
export const   value192 = 192
export const   value193 = 193
export const   value194 = 194
export const   value195 = 195
export const   value196 = 196
export const   value197 = 197
export const   value198 = 198
export const   value199 = 199
export const   value200 = 200
export const   value201 = 201
export const   value202 = 202
export const   value203 = 203
export const   value204 = 204
export const   value205 = 205
export const   value206 = 206
export const   value207 = 207
export const   value208 = 208
export const   value209 = 209
export const   value210 = 210
export const   value211 = 211
export const   value212 = 212
export const   value213 = 213
export const   value214 = 214
export const   value215 = 215
export const   value216 = 216
export const   value217 = 217
export const   value218 = 218
export const   value219 = 219
export const   value220 = 220
export const   value221 = 221
