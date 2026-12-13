# Unions C# 15, DTO et tableaux de transport

Un tableau de tâches reste un Todo[]. Chaque tâche a une seule représentation publique. Accepter une union de TodoEntity et Todo reviendrait à rendre le modèle interne exposable par erreur. L'assembleur actuel conserve donc son rôle.

Pour un journal de synchronisation hétérogène, une [union C#](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/builtin-types/union) permet au compilateur de vérifier le traitement de chaque variante. Le projet traite déjà CS8509 comme une erreur. [System.Text.Json dans .NET 11](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/union-types) sait sérialiser la valeur active d'une union sans ajouter de discriminant. Deux objets ayant des champs voisins deviennent alors difficiles à distinguer à la lecture. Pour une API maîtrisée, choisir un champ stable comme kind et des DTO explicitement autorisés.

## Exemple exécutable

Copier ce bloc dans Changes.cs puis lancer `dotnet run --file Changes.cs`. Le modèle interne est une union, la liste JSON contient deux DTO différents. La génération de métadonnées évite de dépendre de la réflexion.

```csharp
using System.Text.Json;
using System.Text.Json.Serialization;

var id = Guid.NewGuid();
Change[] changes = [new Created(id, "Bonjour"), new Removed(id)];
var metadata = TransportJson.Default.ChangeDtoArray;
var json = JsonSerializer.Serialize(changes.Select(ToDto).ToArray(), metadata);
Console.WriteLine(json);
if (JsonSerializer.Deserialize(json, metadata) is not [CreatedDto, RemovedDto])
    throw new InvalidOperationException("Unexpected change types");

static ChangeDto ToDto(Change change) => change switch
{
    Created c => new CreatedDto(c.Id, c.Text),
    Removed r => new RemovedDto(r.Id)
};

public record Created(Guid Id, string Text);
public record Removed(Guid Id);
public union Change(Created, Removed);

[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]
[JsonDerivedType(typeof(CreatedDto), "created")]
[JsonDerivedType(typeof(RemovedDto), "removed")]
public abstract record ChangeDto(Guid Id);
public sealed record CreatedDto(Guid Id, string Text) : ChangeDto(Id);
public sealed record RemovedDto(Guid Id) : ChangeDto(Id);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(ChangeDto[]))]
internal partial class TransportJson : JsonSerializerContext;
```

Côté TypeScript, la cible du générateur est la suivante.

```ts
type ChangeDto =
  | { kind: "created"; id: string; text: string }
  | { kind: "removed"; id: string };
```

À la création d'un tel endpoint, vérifier le schéma OpenAPI des éléments du tableau, les variantes, le champ requis et les valeurs littérales de kind. Régénérer avec pnpm refresh-api et tester le narrowing TypeScript. Prévoir un rattrapage complet si un ancien client rencontre une variante inconnue sans avancer son curseur à tort. La génération Hey API de ce contrat prospectif reste à tester sur un endpoint réel.

Les [résultats typés des Minimal APIs](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/responses?view=aspnetcore-11.0) traitent un autre sujet, le choix du statut et du corps HTTP. Garder Elyspio.Utils.Results pour les échecs métier et la conversion en ProblemDetails. Une erreur HTTP ne devient pas un élément du tableau de données.
